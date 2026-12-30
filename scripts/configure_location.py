"""Permissões de localização em primeiro plano nos projetos gerados pelo Capacitor."""
from pathlib import Path
import plistlib
import sys
import xml.etree.ElementTree as ET


def configure(platform, root=Path(".")):
    if platform == "android":
        path = root / "android/app/src/main/AndroidManifest.xml"
        uri = "http://schemas.android.com/apk/res/android"
        ET.register_namespace("android", uri)
        key = "{" + uri + "}name"
        xml = ET.parse(path, parser=ET.XMLParser(target=ET.TreeBuilder(insert_comments=True)))
        manifest = xml.getroot()
        names = {p.get(key) for p in manifest.findall("uses-permission")}
        for permission in ("ACCESS_COARSE_LOCATION", "ACCESS_FINE_LOCATION"):
            name = "android.permission." + permission
            if name not in names:
                manifest.insert(0, ET.Element("uses-permission", {key: name}))
        ET.indent(xml)
        xml.write(path, encoding="utf-8", xml_declaration=True)
    elif platform == "ios":
        path = root / "ios/App/App/Info.plist"
        info = plistlib.loads(path.read_bytes())
        purpose = "Ao tocar em Minha posição, você pode centralizar o radar no aparelho e medir distâncias. A leitura é única, durante o uso."
        for key in ("NSLocationWhenInUseUsageDescription", "NSLocationAlwaysAndWhenInUseUsageDescription"):
            info[key] = purpose
        path.write_bytes(plistlib.dumps(info, sort_keys=False))
    else:
        raise ValueError("Plataforma esperada: android ou ios")


if __name__ == "__main__":
    configure(sys.argv[1])
