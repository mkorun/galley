"""Check gate scheduling, command order and release refusals with stubbed tools."""
from pathlib import Path
import json
import os
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest

root = Path(__file__).resolve().parents[2]


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='galley release arguments ')
        self.addCleanup(temporary.cleanup)
        self.target = Path(temporary.name)
        (self.target / 'bin').mkdir()
        (self.target / 'tests/support').mkdir(parents=True)
        (self.target / 'tests/support/check-release-tree.sh').write_text('exec release-tree\n')
        (self.target / 'tests/support/check-package.sh').write_text('exec package-check\n')
        for name in ['check.sh', 'package.json', 'tests/support/check-node.cjs']:
            shutil.copyfile(root / name, self.target / name)
        (self.target / 'node-version.cjs').write_text(
            "if (process.env.TEST_NODE_VERSION) Object.defineProperty(process.versions, 'node', { value: process.env.TEST_NODE_VERSION })",
            encoding='utf-8',
        )
        self.node = shutil.which('node')
        if self.node is None:
            raise RuntimeError('Gate tests require node on PATH')
        for name in ['bash', 'dirname', 'find', 'mktemp', 'rm']:
            executable = shutil.which(name)
            if executable is None:
                raise RuntimeError(f'Gate tests require {name} on PATH')
            wrapper = self.target / 'bin' / name
            wrapper.write_bytes(('#!/bin/sh\nexec ' + shlex.quote(Path(executable).as_posix()) + ' "$@"\n').encode('utf-8'))
            wrapper.chmod(0o755)
        stub = self.target / 'bin/tool.py'
        stub.write_bytes('''from pathlib import Path
import json, os, subprocess, sys
name = sys.argv[1]
arguments = sys.argv[2:]
with Path('calls.jsonl').open('a') as log:
    display = ['<build directory>' if arg.startswith('./.galley-build.') else arg for arg in arguments]
    log.write(json.dumps([name, *display]) + '\\n')
if name == 'node' and arguments == ['tests/support/check-node.cjs']:
    sys.exit(subprocess.run([os.environ['TEST_NODE'], '--require', './node-version.cjs', *arguments], timeout=5).returncode)
if name == 'git':
    if arguments[:1] == ['status'] and '--untracked-files=all' in arguments:
        ignored = '--ignored' in arguments
        # Without the path restriction git would also list ignored dependencies.
        if ignored and arguments[-2:] != ['--', 'dist']:
            print('!! node_modules/')
        print(os.environ.get('DIST_STATUS' if ignored else 'TREE_STATUS', ''), end='')
        if Path('driver-ran').exists():
            print(os.environ.get('LATE_DIST_STATUS' if ignored else 'LATE_TREE_STATUS', ''), end='')
    elif arguments[:1] == ['diff']:
        assert arguments[:-1] == ['diff', '--no-index', '--exit-code', '--', 'dist'], arguments
        assert Path(arguments[-1]).is_dir()
        sys.exit(int(os.environ.get('DIST_CHANGED', '0')))
elif name == 'python3':
    if arguments == ['tests/mutate-context.py', '--list']:
        print(os.environ.get('LIST_MESSAGE', 'equivalence list valid'))
        sys.exit(int(os.environ.get('LIST_EXIT', '0')))
    assert arguments == ['tests/mutate-context.py'], arguments
    Path('driver-ran').touch()
    print(os.environ.get('DRIVER_MESSAGE', 'campaign completed'))
    sys.exit(int(os.environ.get('DRIVER_EXIT', '0')))
elif name == os.environ.get('FAIL_TOOL'):
    sys.exit(74)
'''.encode('utf-8'))
        for name in ['git', 'python3', 'bun', 'node', 'gitleaks', 'release-tree', 'package-check']:
            wrapper = self.target / 'bin' / name
            command = ' '.join(shlex.quote(value) for value in [Path(sys.executable).as_posix(), stub.as_posix(), name])
            wrapper.write_bytes(f'#!/bin/sh\nexec {command} "$@"\n'.encode('utf-8'))
            wrapper.chmod(0o755)
        self.environment = os.environ | {'PATH': str(self.target / 'bin'), 'TEST_NODE': self.node}
        self.environment.pop('CI', None)
        scan_flags = ['--redact', '--no-banner', '--log-level', 'warn']
        self.version_check = [['node', 'tests/support/check-node.cjs']]
        self.ordinary = self.version_check + [
            ['release-tree'], ['python3', 'tests/mutate-context.py', '--list'],
            ['bun', 'run', 'typecheck'], ['bun', 'test', '--coverage'],
            ['node', '--test', '--test-concurrency=1', 'tests/*.test.ts'],
            ['bun', 'run', 'build', '--outDir', '<build directory>'],
            ['git', 'diff', '--no-index', '--exit-code', '--', 'dist', '<build directory>'],
            ['package-check'],
            ['gitleaks', 'git', '.', *scan_flags],
            ['gitleaks', 'git', '.', '--pre-commit', '--staged', *scan_flags],
        ]
        self.status = [
            ['git', 'status', '--porcelain', '--untracked-files=all'],
            ['git', 'status', '--porcelain', '--ignored', '--untracked-files=all', '--', 'dist'],
        ]

    def gate(self, arguments, extra_environment=None):
        (self.target / 'driver-ran').unlink(missing_ok=True)
        log = self.target / 'calls.jsonl'
        log.unlink(missing_ok=True)
        result = subprocess.run([shutil.which('bash'), 'check.sh', *arguments], cwd=self.target,
                                env=self.environment | (extra_environment or {}), capture_output=True, text=True, timeout=10)
        self.calls = [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
        return result

    def test_plain_gate_has_no_campaign_or_cache_lookup(self):
        for name in ['tests/example.test.ts', 'tests/space [brackets].test.ts', 'node_modules/dependency.spec.ts', '.git/metadata.spec.ts']:
            path = self.target / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.touch()
        result = self.gate([], {'DRIVER_EXIT': '75'})
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.calls, self.ordinary)
        self.assertEqual(list(self.target.glob('.galley-build.*')), [])

    def test_plain_gate_rejects_old_node_before_other_checks(self):
        minimum = json.loads((self.target / 'package.json').read_text(encoding='utf-8'))['engines']['node'][2:]
        major, minor, patch = map(int, minimum.split('.'))
        older = f'{major}.{minor}.{patch - 1}' if patch else f'{major - 1}.0.0'
        result = self.gate([], {'TEST_NODE_VERSION': older})
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn(f'Node.js {minimum} or later is required, found {older} on PATH', result.stderr)
        self.assertEqual(self.calls, self.version_check)
        result = self.gate([], {'TEST_NODE_VERSION': minimum})
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.calls, self.ordinary)

    def test_plain_gate_rejects_unrecognised_node_version_without_a_stack_trace(self):
        nightly = '26.14.0-nightly20261201'
        result = self.gate([], {'TEST_NODE_VERSION': nightly})
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(result.stderr.strip(), f'check.sh: cannot read Node.js version "{nightly}"')
        self.assertEqual(self.calls, self.version_check)

    def test_plain_gate_reports_all_misnamed_test_files_before_running_tests(self):
        names = ['root.test.ts', 'tests/x.TEST.ts', 'tests/x.spec.ts', 'ignored/scratch.test.ts',
                 'tests/.hidden.test.ts', "tests/quoted' name_test.ts", 'tests/x.test.tss', 'tests/support/nested.test.ts']
        for name in names:
            path = self.target / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.touch()
        result = self.gate([])
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertCountEqual(result.stderr.splitlines(), [
            f'check.sh: expected tests/<name>.test.ts, found ./{name}' for name in names
        ])
        self.assertEqual(self.calls, self.version_check)

    @unittest.skipIf(sys.platform == 'win32', 'creating a Windows directory symlink can require elevated privileges')
    def test_plain_gate_rejects_directory_symlinks_at_discovery(self):
        outside = self.target / 'node_modules'
        outside.mkdir()
        (outside / 'hidden.test.ts').touch()
        (self.target / 'tests/.linked.test.ts').symlink_to(outside, target_is_directory=True)
        (self.target / 'tests/.hidden').mkdir()
        (self.target / 'tests/.hidden/linked').symlink_to(outside, target_is_directory=True)
        (self.target / 'tests/linked').symlink_to(outside, target_is_directory=True)
        result = self.gate([])
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(result.stderr.strip(), 'check.sh: directory symlink can hide test files: ./tests/linked')
        self.assertEqual(self.calls, self.version_check)

    def test_plain_gate_rejects_bad_equivalence_list_before_tests(self):
        for message in ['Stale equivalence entries', 'Mutation campaign: invalid equivalence list']:
            with self.subTest(message=message):
                result = self.gate([], {'LIST_EXIT': '1', 'LIST_MESSAGE': message})
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertIn(message, result.stdout)
                self.assertEqual(self.calls, self.ordinary[:3])
                self.assertFalse((self.target / 'driver-ran').exists())

    def test_release_runs_exactly_one_campaign_after_ordinary_checks(self):
        result = self.gate(['--release'])
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.calls, self.status + self.ordinary + [['python3', 'tests/mutate-context.py']] + self.status)

    def test_survivor_and_incomplete_campaign_block_release(self):
        for message in ['Unreviewed survivors', 'Mutation campaign did not finish']:
            with self.subTest(message=message):
                result = self.gate(['--release'], {'DRIVER_EXIT': '1', 'DRIVER_MESSAGE': message})
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertIn(message, result.stdout)
                self.assertEqual(self.calls.count(['python3', 'tests/mutate-context.py']), 1)

    def test_invalid_arguments(self):
        for arguments in [['--unknown'], ['--release', 'extra']]:
            result = self.gate(arguments)
            self.assertEqual(result.returncode, 2)
            self.assertIn('usage:', result.stderr)
            self.assertEqual(self.calls, [])

    def test_release_requires_clean_tree_and_gitleaks(self):
        for environment in [{'TREE_STATUS': '?? notes.txt\n'}, {'TREE_STATUS': ' M README.md\n'},
                            {'DIST_STATUS': '!! dist/leftover.log\n'}]:
            result = self.gate(['--release'], environment)
            self.assertEqual(result.returncode, 1)
            self.assertIn('requires a clean tree', result.stderr)
            self.assertEqual(self.calls, self.status)
        (self.target / 'bin/gitleaks').unlink()
        result = self.gate(['--release'])
        self.assertEqual(result.returncode, 1)
        self.assertIn('requires gitleaks on PATH', result.stderr)
        self.assertEqual(self.calls, self.status)
        result = self.gate([])
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.calls, self.ordinary[:-2])
        self.assertIn('gitleaks is left out without it', result.stdout)

    def test_plain_gate_requires_gitleaks_when_ci_is_set(self):
        (self.target / 'bin/gitleaks').unlink()
        for value in ['true', '']:
            with self.subTest(value=value):
                result = self.gate([], {'CI': value})
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertEqual(result.stderr.strip(), 'check.sh: CI requires gitleaks on PATH')
                self.assertEqual(self.calls, [])

    def test_final_clean_tree_includes_ignored_dist(self):
        for status in [
            {'LATE_TREE_STATUS': ' M README.md\n'},
            {'LATE_TREE_STATUS': '?? dist/added-by-build.js\n'},
            {'LATE_DIST_STATUS': '!! dist/added-by-build.log\n'},
        ]:
            result = self.gate(['--release'], status)
            self.assertEqual(result.returncode, 1)
            self.assertIn('requires a clean tree', result.stderr)
            self.assertEqual(self.calls[-2:], self.status)

    def test_changed_dist_and_failed_ordinary_check_stop_before_campaign(self):
        for arguments in [[], ['--release']]:
            result = self.gate(arguments, {'DIST_CHANGED': '1'})
            self.assertEqual(result.returncode, 1, result.stderr)
            self.assertNotIn(['python3', 'tests/mutate-context.py'], self.calls)
        for tool in ['release-tree', 'bun', 'package-check', 'gitleaks']:
            result = self.gate(['--release'], {'FAIL_TOOL': tool})
            self.assertEqual(result.returncode, 74, result.stderr)
            self.assertNotIn(['python3', 'tests/mutate-context.py'], self.calls)


if __name__ == '__main__':
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(ReleaseTests)
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    if not result.wasSuccessful():
        raise SystemExit(1)
    print('release argument handling passed: ordinary checks, one campaign, survivors, incomplete runs and clean tree')
