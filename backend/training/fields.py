import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.db import models


def _fernet():
    key = settings.FIELD_ENCRYPTION_KEY or base64.urlsafe_b64encode(
        hashlib.sha256(('field-encryption:' + settings.SECRET_KEY).encode()).digest()).decode()
    return Fernet(key)


class EncryptedTextField(models.TextField):
    """A text column stored Fernet-encrypted. Values written before encryption
    was added are read back as-is, and encrypted the next time they're saved."""

    def from_db_value(self, value, expression, connection):
        if value is None:
            return value
        try:
            return _fernet().decrypt(value.encode()).decode()
        except InvalidToken:
            return value

    def get_prep_value(self, value):
        value = super().get_prep_value(value)
        if value is None or value == '':
            return value
        return _fernet().encrypt(value.encode()).decode()
