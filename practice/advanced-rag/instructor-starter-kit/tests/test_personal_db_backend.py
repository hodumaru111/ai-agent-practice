"""RAG_DB_BACKEND switch for the personal-schema storage path (no DB connection needed)."""
import pytest

import scripts.personal_db as personal_db


@pytest.mark.parametrize("value", ["personal", "postgres", " Personal ", "POSTGRES"])
def test_enabled_values_turn_on_personal_backend(monkeypatch, value):
    monkeypatch.setenv("RAG_DB_BACKEND", value)
    assert personal_db.enabled() is True


@pytest.mark.parametrize("value", ["", "off", "supabase", "postgresql", "personal_db"])
def test_other_values_keep_default_backend(monkeypatch, value):
    monkeypatch.setenv("RAG_DB_BACKEND", value)
    assert personal_db.enabled() is False


def test_unset_keeps_default_backend(monkeypatch):
    monkeypatch.delenv("RAG_DB_BACKEND", raising=False)
    assert personal_db.enabled() is False
