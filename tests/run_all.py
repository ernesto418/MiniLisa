"""Runs every test: builds fresh fixtures, then each test file in its own process."""
import subprocess, sys
from pathlib import Path
here = Path(__file__).resolve().parent
subprocess.run([sys.executable, str(here / 'make_fixtures.py')], check=True)
bad = []
for t in ['test_notes.py', 'test_shared.py']:
    print(f'\n========== {t} ==========', flush=True)
    if subprocess.run([sys.executable, '-u', str(here / t)], cwd=here).returncode: bad.append(t)
print('\n' + ('FAILED: ' + ', '.join(bad) if bad else 'ALL TEST FILES PASSED'))
sys.exit(1 if bad else 0)
