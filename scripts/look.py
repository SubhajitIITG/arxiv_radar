"""Publish the colour palette chosen in Admin.

The owner saves the palette to the private repo (private/look.json). This copies only the palette
name, checked against the known palettes, to data/look.json, which every visitor's page reads.
"""
import json
import pathlib

ALLOWED = {"", "paper", "lagoon", "plum", "saffron", "forest", "violet", "graphite"}
SRC = pathlib.Path("private_repo/private/look.json")
DST = pathlib.Path("data/look.json")


def main():
    if not SRC.exists():
        print("look: no palette saved in the private repo (kept the current one)")
        return
    try:
        palette = json.loads(SRC.read_text()).get("palette", "")
    except (ValueError, AttributeError):
        print("look: private/look.json is not valid (kept the current one)")
        return
    if palette not in ALLOWED:
        print(f"look: unknown palette {palette!r} (kept the current one)")
        return
    new = json.dumps({"palette": palette}) + "\n"
    if DST.exists() and DST.read_text() == new:
        print(f"look: palette unchanged ({palette or 'default'})")
        return
    DST.write_text(new)
    print(f"look: palette set to {palette or 'default'}")


if __name__ == "__main__":
    main()
