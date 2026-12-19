import { useEffect, useRef, useState } from 'react';

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'code_93', 'itf', 'codabar', 'qr_code'];

async function makeDetector() {
  if ('BarcodeDetector' in window) {
    try {
      const have = await window.BarcodeDetector.getSupportedFormats();
      const f = FORMATS.filter((x) => have.includes(x));
      if (f.length) return new window.BarcodeDetector({ formats: f });
    } catch { /* fall through to the built-in reader */ }
  }
  // Phones without a built-in reader (e.g. iPhones) use a bundled one, served from our own site.
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'), import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  prepareZXingModule({ overrides: { locateFile: (p, pre) => (p.endsWith('.wasm') ? wasmUrl : pre + p) } });
  return new BarcodeDetector({ formats: FORMATS });
}

// Full-screen camera that calls onCode(text) for each barcode it reads.
// With `keepOpen`, it stays open so items can be scanned one after another;
// the same item counts again once it has left the frame and comes back. onCode may
// return { ok, text } to show what happened (a low beep when not found).
// `info` is shown under the camera (e.g. the bill so far), `doneText` on the button.
export default function Scanner({ onCode, onClose, keepOpen = false, title = 'Scan a barcode', info = null, doneText = '' }) {
  const video = useRef(null);
  const [err, setErr] = useState('');
  const [last, setLast] = useState(null);
  const cb = useRef(onCode); cb.current = onCode;

  useEffect(() => {
    let stream, stop = false, det, timer, prev = '', prevAt = 0;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
        if (stop) return;
        video.current.srcObject = stream;
        await video.current.play();
        det = await makeDetector();
      } catch (e) {
        setErr(e?.name === 'NotAllowedError' ? 'Camera permission was refused. Allow the camera for this site in your browser settings.' : 'Couldn\'t start the camera on this device.');
        return;
      }
      const tick = async () => {
        if (stop) return;
        try {
          if (video.current.readyState >= 2) {
            const codes = await det.detect(video.current);
            const c = codes[0]?.rawValue?.trim();
            const now = Date.now();
            // Count a code once while it stays in view; the same item counts again
            // only after it has left the frame (no code seen for 0.6 s).
            if (!c && prev && now - prevAt > 600) prev = '';
            if (c && c === prev) prevAt = now;
            if (c && c !== prev) {
              prev = c; prevAt = now;
              const r = cb.current(c) || { ok: true, text: `Read: ${c}` };
              beep(r.ok ? 1450 : 380); navigator.vibrate?.(r.ok ? 60 : [60, 80, 60]);
              setLast({ ...r, at: now });
              if (!keepOpen) { onClose(); return; }
            }
          }
        } catch { /* keep trying */ }
        timer = setTimeout(tick, 180);
      };
      tick();
    })();
    return () => { stop = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
      <div className="card" style={{ gap: 10 }}>
        <h3 style={{ margin: 0 }}>{title}</h3>
        {err ? <p className="err">{err}</p> : (
          <div style={{ position: 'relative', borderRadius: 12, overflow: 'hidden', background: '#000', aspectRatio: '4/3' }}>
            <video ref={video} playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
            <div style={{ position: 'absolute', left: '10%', right: '10%', top: '42%', height: 2, background: 'var(--acc)', boxShadow: '0 0 12px var(--acc)' }} />
          </div>
        )}
        <p className="small" role="status" style={{ margin: 0, fontWeight: 600, color: !last ? 'var(--mut)' : last.ok ? 'var(--good)' : 'var(--warn)' }}>
          {last ? last.text : keepOpen ? 'Scan items one after another. Hold each barcode inside the frame.' : 'Hold the barcode inside the frame.'}
        </p>
        {info}
        <button type="button" className="btn" onClick={onClose}>{keepOpen ? (doneText || 'Done scanning') : 'Cancel'}</button>
      </div>
    </div>
  );
}

function beep(freq = 1450) {
  try {
    const a = new (window.AudioContext || window.webkitAudioContext)();
    const o = a.createOscillator(); const g = a.createGain();
    o.frequency.value = freq; g.gain.value = 0.08; o.connect(g); g.connect(a.destination);
    o.start(); o.stop(a.currentTime + 0.09); setTimeout(() => a.close(), 300);
  } catch { /* no sound */ }
}
