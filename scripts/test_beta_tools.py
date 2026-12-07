import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile
import package_beta


class BetaToolsTest(unittest.TestCase):
    def test_bundle_pairs_source_retains_licenses_and_excludes_personal_state_and_legacy_helper(self):
        with tempfile.TemporaryDirectory(prefix='language-bee-package-') as folder:
            root = Path(folder)
            sources = {'package.json': '{"version":"0.3.0.16"}', 'package-lock.json': '{}',
                       'dist/manifest.json': '{"version":"0.3.0.16","version_name":"0.3.0.16"}', 'dist/index.html': 'fixture',
                       'THIRD_PARTY_NOTICES.md': 'DualSubs / wordfreq / edge-tts attribution', 'LICENSE': 'GPL version 3', 'SOURCE.md': 'build instructions', 'INSTALL.md': 'bilingual guide',
                       'licenses/DualSubs-MIT.txt': 'Copyright Nicholas Rose / MIT', 'licenses/VOCABULARY_DATA_LICENSE.md': 'wordfreq / Robyn Speer / CC BY-SA 4.0',
                       'licenses/CC-BY-SA-4.0.txt': 'Attribution-ShareAlike 4.0', 'licenses/edge-tts/LICENSE.txt': 'GNU LGPL',
                       'licenses/edge-tts/drm.py': 'legacy fixture', 'src/content/main-world.js': 'main-world bridge',
                       'src/content/netflix-tracks.ts': 'classifier', 'src/manifest.json': '{}', 'docs/BETA_START.html': 'help', 'docs/PRIVACY.md': 'privacy notice',
                       'src/speech/assets.ts': 'assets', 'public/kokoro/tokenizer.json': '{}',
                       'public/kokoro/g2p/ood.onnx': 'model', 'licenses/kokoro/Misaki-Apache-2.0.txt': 'license',
                       'scripts/speech_server.py': 'legacy source', 'src/shared/speech-config.json': '{}', '.speech-client-id': 'private', '.env': 'private', 'artifacts/private.json': 'private'}
            for name, content in sources.items():
                path = root / name; path.parent.mkdir(parents=True, exist_ok=True); path.write_text(content)
            tracked = '\0'.join(sources).encode()
            with patch('package_beta.subprocess.check_output', side_effect=['fixture-commit\n', '', tracked]), patch('package_beta.subprocess.run') as build:
                output = package_beta.package(root)
                build.assert_called_once_with(['npm', 'run', 'build'], cwd=root, check=True,
                                              env={**package_beta.os.environ, 'FEATURE_AUTO_TRANSLATE': '0'})
            with zipfile.ZipFile(output) as archive:
                self.assertIsNone(archive.testzip())
                self.assertIn('manifest.json', archive.namelist())
                self.assertFalse(any('.env' in name or 'client-id' in name or '..' in name for name in archive.namelist()))
                self.assertFalse(any(name.startswith('speech/') for name in archive.namelist()))
                self.assertIn('GPL', archive.read('LICENSE').decode())
                self.assertEqual(archive.read('PRIVACY.md'), b'privacy notice')
                self.assertTrue({'INSTALL.md', '开始使用.html', 'BUILD_INFO.json'}.isdisjoint(archive.namelist()))
                self.assertNotIn('third-party/licenses/edge-tts/LICENSE.txt', archive.namelist())
                self.assertIn('Nicholas Rose', archive.read('third-party/licenses/DualSubs-MIT.txt').decode())
                self.assertIn('wordfreq', archive.read('third-party/licenses/VOCABULARY_DATA_LICENSE.md').decode())
                self.assertIn('Attribution-ShareAlike', archive.read('third-party/licenses/CC-BY-SA-4.0.txt').decode())
                source_file = output.with_name('language-bee-0.3.0.16-source.zip')
            with zipfile.ZipFile(source_file) as archive:
                self.assertIsNone(archive.testzip())
                self.assertNotIn('language-bee/scripts/speech_server.py', archive.namelist())
                self.assertNotIn('language-bee/src/shared/speech-config.json', archive.namelist())
                self.assertNotIn('language-bee/licenses/edge-tts/drm.py', archive.namelist())
                self.assertIn('language-bee/src/content/main-world.js', archive.namelist())
                self.assertFalse(any('.env' in name or 'client-id' in name or 'private.json' in name for name in archive.namelist()))
                self.assertEqual(json.loads(archive.read('SOURCE_BUILD_INFO.json'))['sourceCommit'], 'fixture-commit')
            with patch('package_beta.subprocess.check_output', side_effect=['fixture-commit\n', ' M src/changed.ts']):
                with self.assertRaisesRegex(ValueError, '未提交'):
                    package_beta.package(root)


if __name__ == '__main__':
    unittest.main()
