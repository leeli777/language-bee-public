"""Verify a local binary/source pair; never upload or approve distribution."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import zipfile


def checked_files(archive, metadata):
    info = json.loads(archive.read(metadata))
    if set(archive.namelist()) != set(info['sha256']) | {metadata}:
        raise ValueError('归档文件清单与校验表不一致。')
    for name, expected in info['sha256'].items():
        if hashlib.sha256(archive.read(name)).hexdigest() != expected:
            raise ValueError('归档文件校验失败：' + name)
    return info


def scan_retired_routes(archive):
    # Match retired provider identifiers. Emma is also the name of a current Kokoro voice.
    markers = {
        'retiredG2P': b'ph' + b'onemizer|e' + b'speak[-_]?ng',
        'retiredTranslation': b'my' + b'memory',
        'retiredVoice': rb'em' + b'maSpeechEnabled|en-US-em' + b'ma',
        'retiredDictionaryVoice': b'you' + b'dao',
        'retiredTranslateVoice': b'translate_' + b'tts|translate\\.google\\.com',
        'retiredIdentityHeader': b'sec-ms-' + b'gec|speech\\.platform\\.bing\\.com|msedgeservices\\.com'
    }
    patterns = {name: re.compile(pattern, re.IGNORECASE) for name, pattern in markers.items()}
    findings = dict.fromkeys(patterns, 0)
    for name in archive.namelist():
        data = archive.read(name)
        for category, pattern in patterns.items():
            matches = pattern.findall(data)
            if not matches:
                continue
            findings[category] += len(matches)
    if any(findings.values()):
        raise ValueError(f'归档发现已退役路由标记：{findings}')
    return {'routeHits': findings}


def verify(binary):
    with zipfile.ZipFile(binary) as archive:
        internal = {'INSTALL.md', '开始使用.html', 'BUILD_INFO.json'}
        if any(Path(name).name in internal for name in archive.namelist()) or archive.testzip():
            raise ValueError('商店包含内部资料或 ZIP 校验失败。')
        source_path = binary.with_name(binary.name.removesuffix('-store.zip') + '-source.zip')
        for name in ['LICENSE', 'SOURCE.md', 'THIRD_PARTY_NOTICES.md', 'PRIVACY.md',
                     'third-party/licenses/DualSubs-MIT.txt', 'third-party/licenses/CC-BY-SA-4.0.txt',
                     'third-party/licenses/VOCABULARY_DATA_LICENSE.md',
                     'third-party/licenses/kokoro/LICENSE-Kokoro.txt',
                     'third-party/licenses/kokoro/NOTICE.md',
                     'third-party/licenses/kokoro/ONNX-Runtime-MIT.txt',
                     'third-party/licenses/kokoro/ONNX-Runtime-ThirdPartyNotices.txt',
                     'third-party/licenses/kokoro/Misaki-Apache-2.0.txt']:
            if not archive.read(name):
                raise ValueError('缺少许可或隐私材料：' + name)
        manifest = json.loads(archive.read('manifest.json'))
        allowed = {'https://*.netflix.com/*', 'https://*.youtube.com/*',
                   'https://api.dictionaryapi.dev/*', 'https://api.datamuse.com/*',
                   'https://modelscope.cn/*', 'https://cdn-lfs-cn-1.modelscope.cn/*',
                   'https://hf-mirror.com/*', 'https://huggingface.co/*',
                   'https://us.aws.cdn.hf.co/*', 'https://cdn-lfs.huggingface.co/*'}
        if set(manifest['permissions']) != {'storage', 'offscreen'} or set(manifest['host_permissions']) != allowed:
            raise ValueError('主机或扩展权限不符合当前 beta 发布范围。')
        expected_csp = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; worker-src 'self';"
        speech_html = archive.read('src/speech/index.html').decode()
        speech_csp = ("connect-src 'self'"
                      " https://modelscope.cn/models/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/342bdb72ac003fa6ea7de2526a2bcece78cd6575/"
                      " https://hf-mirror.com/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/"
                      " https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/"
                      " https://cdn-lfs-cn-1.modelscope.cn"
                      " https://us.aws.cdn.hf.co"
                      " https://cdn-lfs.huggingface.co"
                      )
        if f'content="{speech_csp}"' not in speech_html:
            raise ValueError('语音下载 CSP 缺少固定仓库修订版或 CDN 路径。')
        if manifest['content_security_policy']['extension_pages'] != expected_csp:
            raise ValueError('扩展 CSP 与本地 ONNX Runtime 配置不匹配。')
        runtime = ['tokenizer.json', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm',
                   'g2p/ood.onnx', 'g2p/ood.json', 'g2p/us_gold.json', 'g2p/us_silver.json',
                   'g2p/gb_gold.json', 'g2p/gb_silver.json']
        for name in runtime:
            if not archive.getinfo('kokoro/' + name).file_size:
                raise ValueError('缺少离线语音资源：' + name)
        def check_weights(bundle, expected):
            names = [name for name in bundle.namelist() if name.endswith(('.onnx', '.bin'))]
            if names != [expected] or hashlib.sha256(bundle.read(expected)).hexdigest() != '757759c3e3ccb0bf59c379b1671c9834a27543ceaefd6846850823633b9665a1':
                raise ValueError('归档模型清单或 G2P 校验不匹配。')
        check_weights(archive, 'kokoro/g2p/ood.onnx')
        if any(name.startswith('speech/') or '/.' in name or '/speech/amy/' in name for name in archive.namelist()):
            raise ValueError('安装包含旧辅助服务、旧语音模型或隐藏文件。')
        with zipfile.ZipFile(source_path) as source:
            source_info = checked_files(source, 'SOURCE_BUILD_INFO.json')
            source_manifest = json.loads(source.read('language-bee/src/manifest.json'))
            if manifest['version'] != manifest['version_name'] or any(
                manifest[key] != source_manifest[key] or manifest[key] != source_info['version']
                for key in ('version', 'version_name')
            ):
                raise ValueError('安装包与源码版本不一致。')
            for name, original in [('LICENSE', 'LICENSE'), ('SOURCE.md', 'SOURCE.md'),
                                   ('THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.md'), ('PRIVACY.md', 'docs/PRIVACY.md')]:
                if archive.read(name) != source.read('language-bee/' + original):
                    raise ValueError('安装包与源码材料不一致：' + name)
            required = ['src/content/main-world.js', 'src/content/netflix-tracks.ts', 'src/manifest.json',
                         'src/speech/kokoro.ts', 'src/speech/assets.ts',
                         'licenses/kokoro/Misaki-Apache-2.0.txt', 'public/kokoro/tokenizer.json']
            check_weights(source, 'language-bee/public/kokoro/g2p/ood.onnx')
            for name in required:
                if not source.getinfo('language-bee/' + name).file_size:
                    raise ValueError('源码包缺少必要的构建或许可材料。')
            for name in ['scripts/speech_server.py', 'src/shared/speech-config.json']:
                if 'language-bee/' + name in source.namelist():
                    raise ValueError('源码包包含旧语音辅助服务。')
            return {'version': source_info['version'], 'sourceCommit': source_info['sourceCommit'], 'binary': binary.name,
                    'binaryBytes': binary.stat().st_size, 'binarySha256': hashlib.sha256(binary.read_bytes()).hexdigest(),
                    'source': source_path.name, 'sourceBytes': source_path.stat().st_size,
                    'sourceSha256': hashlib.sha256(source_path.read_bytes()).hexdigest(),
                    'extensionInstalledBytes': sum(item.file_size for item in archive.infolist()),
                    'voiceModelBytes': 0,
                    'binaryFiles': len(archive.namelist()), 'sourceFiles': len(source.namelist()),
                    'retiredRouteScan': {'install': scan_retired_routes(archive), 'source': scan_retired_routes(source)},
                    'distributionCleared': False, 'published': False}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('binary', type=Path)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    result = json.dumps(verify(args.binary), ensure_ascii=False, indent=2) + '\n'
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(result)
    print(result)
