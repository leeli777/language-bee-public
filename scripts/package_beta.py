"""Build a clean store-format ZIP and matching corresponding-source ZIP; never publish."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parent.parent


def write_zip(output, files):
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as archive:
        for name, data in sorted(files.items()):
            entry = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = (0o100755 if name.endswith('.command') else 0o100644) << 16
            archive.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED)


def checksums(files):
    return {name: hashlib.sha256(data).hexdigest() for name, data in files.items()}


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode()


def package(root=ROOT):
    commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
    dirty = bool(subprocess.check_output(['git', 'status', '--porcelain', '--untracked-files=normal'], cwd=root, text=True))
    if dirty:
        raise ValueError('工作区有未提交改动；请先验证并提交，再生成可追溯的商店发布包。')
    subprocess.run(['npm', 'run', 'build'], cwd=root, check=True,
                   env={**os.environ, 'FEATURE_AUTO_TRANSLATE': '0'})
    manifest = json.loads((root / 'dist/manifest.json').read_text())
    metadata = json.loads((root / 'package.json').read_text())
    version = metadata['version']
    if manifest.get('version_name') != version or manifest['version'] != version:
        raise ValueError('请先构建与 package.json 版本一致的商店产物。')
    files = {path.relative_to(root / 'dist').as_posix(): path.read_bytes()
             for path in sorted((root / 'dist').rglob('*')) if path.is_file()}
    internal = {'INSTALL.md', '开始使用.html', 'BUILD_INFO.json'}
    if any(Path(name).name in internal or name.startswith('.') or '/.' in name or name.endswith('.map') for name in files):
        raise ValueError('产物含内部资料、隐藏文件或 source map；请清理构建目录。')
    for name in ['LICENSE', 'SOURCE.md', 'THIRD_PARTY_NOTICES.md']:
        files[name] = (root / name).read_bytes()
    files['PRIVACY.md'] = (root / 'docs/PRIVACY.md').read_bytes()
    for path in sorted((root / 'licenses').rglob('*')):
        if path.is_file() and path.suffix != '.gz' and 'edge-tts' not in path.parts:
            files['third-party/' + path.relative_to(root).as_posix()] = path.read_bytes()
    for dependency in metadata.get('dependencies', {}):
        licenses = sorted((root / 'node_modules' / dependency).glob('LICENSE*'))
        if not licenses and dependency == 'onnxruntime-web':
            # The npm tarball omits the license. Retain Microsoft's license and notices above.
            if (root / 'licenses/kokoro/ONNX-Runtime-MIT.txt').is_file():
                continue
        if not licenses:
            raise ValueError('缺少第三方许可：' + dependency)
        files['third-party/' + dependency.replace('/', '-') + '-LICENSE.txt'] = licenses[0].read_bytes()
    # Only tracked build inputs and synthetic tests; never include local artifacts, user backups or env files.
    tracked = subprocess.check_output(['git', 'ls-files', '-z'], cwd=root).decode().split('\0')
    roots = ('src/', 'public/', 'scripts/', 'tests/', 'licenses/')
    names = {'package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig.json', 'vitest.config.ts',
             'README.md', 'INSTALL.md', 'LICENSE', 'SOURCE.md', 'THIRD_PARTY_NOTICES.md', '.gitignore', '.nvmrc',
             'docs/BETA_START.html', 'docs/CHROME_STORE_DRAFT.md', 'docs/PRIVACY.md'}
    retired = {'scripts/speech_server.py', 'scripts/speech_bootstrap.py', 'scripts/speech-helper.mjs',
               'scripts/test_speech_server.py', 'scripts/启动语音.command', 'src/shared/speech-config.json'}
    source = {'language-bee/' + name: (root / name).read_bytes() for name in tracked
              if name and name not in retired and not name.startswith('licenses/edge-tts/') and (name.startswith(roots) or name in names)}
    required = ['src/content/main-world.js', 'src/content/netflix-tracks.ts', 'src/manifest.json',
                'package-lock.json', 'SOURCE.md', 'LICENSE',
                'src/speech/assets.ts', 'public/kokoro/tokenizer.json',
                'public/kokoro/g2p/ood.onnx', 'licenses/kokoro/Misaki-Apache-2.0.txt']
    if any('language-bee/' + name not in source for name in required):
        raise ValueError('源码包缺少必要的已跟踪构建材料。')
    source['SOURCE_BUILD_INFO.json'] = json_bytes({'version': version, 'sourceCommit': commit, 'sha256': checksums(source)})
    output = root / 'artifacts' / ('language-bee-' + version + '-store.zip')
    output.parent.mkdir(exist_ok=True)
    source_output = output.with_name('language-bee-' + version + '-source.zip')
    write_zip(source_output, source)
    write_zip(output, files)
    return output


if __name__ == '__main__':
    output = package()
    print(str(output))
    print('SHA256 ' + hashlib.sha256(output.read_bytes()).hexdigest())
    source = output.with_name(output.name.removesuffix('-store.zip') + '-source.zip')
    print(str(source))
    print('SHA256 ' + hashlib.sha256(source.read_bytes()).hexdigest())
