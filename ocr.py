"""Read text from pictures with the OCR engine built into Windows 10/11 (Windows.Media.Ocr): offline, nothing to
download, uses the languages installed in Windows. Also pulls the page pictures out of scanned PDFs (JPEG pages) so
they can be read."""
import base64
import os
import subprocess
import tempfile

PS = r"""
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, [Type]$type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; $t.Result }
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($engine -eq $null) { Write-Output '##NOENGINE'; exit }
foreach ($p in $args) {
  Write-Output ('##FILE ' + $p)
  try {
    $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($p)) ([Windows.Storage.StorageFile])
    $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bmp = Await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $res = Await ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
    foreach ($l in $res.Lines) { Write-Output $l.Text }
    $stream.Dispose()
  } catch { Write-Output ('##ERR ' + $_.Exception.Message) }
}
"""


def ocr_files(paths, timeout=180):
    """{path: text} for each image path (PNG, JPEG, BMP, GIF, TIFF). Raises RuntimeError if Windows OCR is missing."""
    paths = [os.path.abspath(p) for p in paths if os.path.isfile(p)]
    if not paths:
        return {}
    enc = base64.b64encode(PS.encode("utf-16-le")).decode()
    # the script reads the file list from $args, passed after -EncodedCommand is not possible, so write a tiny wrapper
    wrapper = os.path.join(tempfile.gettempdir(), "quasar_ocr.ps1")
    with open(wrapper, "w", encoding="utf-8-sig") as f:
        f.write(PS)
    r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", wrapper, *paths],
                       capture_output=True, timeout=timeout, creationflags=0x08000000)
    out = r.stdout.decode("utf-8", errors="replace")
    if "##NOENGINE" in out:
        raise RuntimeError("Windows text recognition is not available for your languages. Add a language with OCR in Windows Settings > Time & language.")
    res, cur = {}, None
    for line in out.splitlines():
        if line.startswith("##FILE "):
            cur = os.path.abspath(line[7:].strip()); res[cur] = []
        elif cur is not None:
            res[cur].append(line)
    return {k: "\n".join(v).strip() for k, v in res.items()}


def ocr_image(path):
    r = ocr_files([path])
    text = next(iter(r.values()), "")
    if text.startswith("##ERR"):
        raise RuntimeError("Could not read that picture: " + text[6:])
    return text


def pdf_page_jpegs(path, max_pages=40):
    """The JPEG pictures that make up a scanned PDF's pages, written to temp files: [(page_number, file)]."""
    try:
        import pypdf
    except Exception:
        return []
    out = []
    tmp = tempfile.mkdtemp(prefix="quasar_scan_")
    try:
        r = pypdf.PdfReader(path)
        for i, page in enumerate(r.pages[:max_pages]):
            res = page.get("/Resources") or {}
            xo = res.get("/XObject") if hasattr(res, "get") else None
            if not xo:
                continue
            xo = xo.get_object()
            best = None
            for name in xo:
                obj = xo[name].get_object()
                if obj.get("/Subtype") != "/Image":
                    continue
                filt = obj.get("/Filter")
                filters = [str(x) for x in filt] if isinstance(filt, list) or hasattr(filt, "__iter__") and not isinstance(filt, str) else [str(filt)]
                if "/DCTDecode" not in filters:
                    continue
                w, h = int(obj.get("/Width", 0)), int(obj.get("/Height", 0))
                if best is None or w * h > best[0]:
                    best = (w * h, obj)
            if best:
                data = best[1]._data  # the raw JPEG bytes (DCTDecode is the JPEG format itself)
                f = os.path.join(tmp, f"page{i + 1}.jpg")
                with open(f, "wb") as fh:
                    fh.write(data)
                out.append((i + 1, f))
    except Exception:
        pass
    return out


def ocr_scanned_pdf(path, max_pages=40):
    pages = pdf_page_jpegs(path, max_pages)
    if not pages:
        return ""
    texts = ocr_files([f for _, f in pages])
    parts = []
    for n, f in pages:
        t = texts.get(os.path.abspath(f), "")
        if t.startswith("##ERR"):
            t = ""
        parts.append(f"--- page {n} (read from the scan) ---\n{t}")
        try:
            os.remove(f)
        except OSError:
            pass
    return "\n\n".join(parts).strip()


if __name__ == "__main__":
    import sys
    print(ocr_image(sys.argv[1]))
