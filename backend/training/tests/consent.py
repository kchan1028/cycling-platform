def withdrawal(client):
    """What the page sends to withdraw the consent now in force."""
    return {'consent': False, 'consent_stamp': client.get('/api/athletes/').json()[0]['consent_stamp']}
