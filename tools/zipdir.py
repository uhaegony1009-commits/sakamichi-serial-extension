"""폴더를 zip 으로 (경로 구분자 '/', 웹 스토어용). 사용: python zipdir.py <폴더> <zip>"""
import os
import sys
import zipfile

src, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as z:
    for root, _, names in os.walk(src):
        for n in names:
            p = os.path.join(root, n)
            z.write(p, os.path.relpath(p, src).replace(os.sep, "/"))
    print("\n".join(z.namelist()))
    if "manifest.json" in z.namelist():
        print("key in manifest:", b'"key"' in z.read("manifest.json"))
