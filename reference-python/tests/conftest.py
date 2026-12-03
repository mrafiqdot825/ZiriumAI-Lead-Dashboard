import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / "reference-python" / "tools"))

import engine  # noqa: E402


@pytest.fixture(scope="session")
def cfg():
    return engine.Config(ROOT)


@pytest.fixture
def ctx(cfg):
    return engine.Ctx(cfg, {"defaults": {}})
