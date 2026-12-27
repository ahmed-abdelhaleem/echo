"""Convert Poly Haven downloads (CC0) into the game's formats. Needs only Pillow.

    python3 -I tools/convert-polyhaven.py material <folder> <id> <pixels> [--no-color]
    python3 -I tools/convert-polyhaven.py prop <folder> <id> <pixels>

material: <folder>/<id>_{diff,nor_gl,arm}.jpg -> public/assets/materials/<id>_{color,normal,arm}.webp
prop:     <folder>/<id>.gltf and what it names -> public/assets/props/<id>.glb with WebP pictures inside
"""
import io
import json
import struct
import sys
from pathlib import Path

from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "public" / "assets"
QUALITY = {"color": 82, "normal": 88, "arm": 80}


def webp(source: Path, pixels: int, kind: str) -> bytes:
    image = Image.open(source).convert("RGB")
    if image.width > pixels:
        image = image.resize((pixels, round(image.height * pixels / image.width)), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    image.save(out, "WEBP", quality=QUALITY[kind], method=6)
    return out.getvalue()


def material(folder: Path, name: str, pixels: int, color: bool) -> None:
    for source, kind in (("diff", "color"), ("nor_gl", "normal"), ("arm", "arm")):
        if kind == "color" and not color:
            continue
        data = webp(folder / f"{name}_{source}.jpg", pixels, kind)
        (OUT / "materials" / f"{name}_{kind}.webp").write_bytes(data)
        print(f"{name}_{kind}.webp {len(data) / 1e6:.2f} MB")


def prop(folder: Path, name: str, pixels: int) -> None:
    gltf = json.loads((folder / f"{name}.gltf").read_text())
    if len(gltf["buffers"]) != 1:
        raise SystemExit("expected one buffer")
    body = bytearray((folder / gltf["buffers"][0]["uri"]).read_bytes())
    for image in gltf.get("images", []):
        uri = image.pop("uri")
        kind = "normal" if "_nor" in uri else "arm" if "_arm" in uri else "color"
        data = webp(folder / uri, pixels, kind)
        body += b"\0" * (-len(body) % 4)
        gltf["bufferViews"].append({"buffer": 0, "byteOffset": len(body), "byteLength": len(data)})
        image.update(mimeType="image/webp", bufferView=len(gltf["bufferViews"]) - 1)
        body += data
    for texture in gltf.get("textures", []):
        texture["extensions"] = {"EXT_texture_webp": {"source": texture.pop("source")}}
    for key in ("extensionsUsed", "extensionsRequired"):
        gltf[key] = sorted({*gltf.get(key, []), "EXT_texture_webp"})
    body += b"\0" * (-len(body) % 4)
    gltf["buffers"] = [{"byteLength": len(body)}]
    text = json.dumps(gltf, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    total = 12 + 8 + len(text) + 8 + len(body)
    glb = struct.pack("<III", 0x46546C67, 2, total) + struct.pack("<II", len(text), 0x4E4F534A) + text
    glb += struct.pack("<II", len(body), 0x004E4942) + bytes(body)
    (OUT / "props" / f"{name}.glb").write_bytes(glb)
    print(f"{name}.glb {len(glb) / 1e6:.2f} MB")


if __name__ == "__main__":
    what, where, which, size = sys.argv[1:5]
    if what == "material":
        material(Path(where), which, int(size), "--no-color" not in sys.argv)
    else:
        prop(Path(where), which, int(size))
