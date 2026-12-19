#!/usr/bin/env python3
"""Zapíše zdroj pre SideStore / AltStore (sidestore.json) pre Agenti na iPhone.
Použitie: ios-source.py <cesta k Agenti.ipa> – verzia z ios/project.yml, novinky z ios/NOVINKY.txt."""
import json, os, re, sys, datetime

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ipa = sys.argv[1]
yml = open(os.path.join(root, 'ios', 'project.yml'), encoding='utf-8').read()
version = re.search(r'MARKETING_VERSION:\s*"?([0-9.]+)"?', yml).group(1)
build = re.search(r'CURRENT_PROJECT_VERSION:\s*"?([0-9]+)"?', yml).group(1)
try:
    notes = open(os.path.join(root, 'ios', 'NOVINKY.txt'), encoding='utf-8').read().strip()
except OSError:
    notes = ''
url = 'https://github.com/s6f8ws6nmf-wq/Agenti/releases/download/ios/Agenti.ipa'
icon = 'https://raw.githubusercontent.com/s6f8ws6nmf-wq/Agenti/main/ios/Resources/Assets.xcassets/AppIcon.appiconset/icon-1024.png'
size = os.path.getsize(ipa)
date = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
desc = ('Všetci AI agenti v jednej appke: Claude, ChatGPT, Grok, Gemini, Arena a ďalší cez web, '
        'rozhovory cez API s porovnaním odpovedí, počítadlo tokenov a obľúbené prompty.')
src = {
    'name': 'Agenti',
    'identifier': 'app.agenti.source',
    'subtitle': 'Agenti pre iPhone a iPad',
    'description': desc,
    'iconURL': icon,
    'tintColor': '#F2621F',
    'website': 'https://github.com/s6f8ws6nmf-wq/Agenti',
    'apps': [{
        'name': 'Agenti',
        'bundleIdentifier': 'app.agenti.ios',
        'developerName': 'Agenti',
        'subtitle': 'Všetci AI agenti v jednej appke',
        'localizedDescription': desc,
        'iconURL': icon,
        'tintColor': '#F2621F',
        'category': 'productivity',
        'version': version,
        'buildVersion': build,
        'versionDate': date,
        'versionDescription': notes,
        'downloadURL': url,
        'size': size,
        'minOSVersion': '16.0',
        'versions': [{
            'version': version, 'buildVersion': build, 'date': date, 'localizedDescription': notes,
            'downloadURL': url, 'size': size, 'minOSVersion': '16.0'
        }],
        'appPermissions': {
            'entitlements': [],
            'privacy': {
                'NSCameraUsageDescription': 'Fotoaparát môžu použiť stránky agentov, keď im chceš poslať fotku.',
                'NSMicrophoneUsageDescription': 'Mikrofón môžu použiť stránky agentov na hlasový rozhovor alebo diktovanie.'
            }
        }
    }],
    'news': []
}
print(json.dumps(src, ensure_ascii=False, indent=2))
