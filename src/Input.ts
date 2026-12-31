/* EKRAN VE GİRİŞ — uygulamanın geri kalanı fare + klavye + tam boy ekran için yazılmıştır; buradaki çeviriler tek yerde durur:
   1. EKRAN ÖLÇEĞİ   küçük ekranda bütün arayüz orantılı küçülür.
   2. DOKUNMATİK     parmak hareketleri fare hareketlerine çevrilir (basılı tut = sağ tık, çift dokunma = çift tık, iki parmak = kaydır + yakınlaş …).
   3. BACKSPACE      yazı yazılmıyorken Esc'tir (tablet klavyelerinde Esc yok).
   main.tsx'in İLK içe aktarmasıdır: pencere dinleyicileri çizim programınınkilerden önce kaydolur. */
import { create } from 'zustand';

/* ───────────────────────────── EKRAN ÖLÇEĞİ ─────────────────────────────
   Goker, 26 Ara 2026: "8 inç tablete kadar desteklesin; 10,5 inç altına düşünce her şey bir tık daha küçülsün; web sayfasına sığsın".
   Pencere `FIT_W` × `FIT_H`den küçükse arayüzün TAMAMI (yazı, düğme, panel, sahne) orantılı küçülür — en çok `MIN_SCALE`e kadar. Ondan da darsa
   düzen değişir (store.useChrome: başlık sadeleşir → telefon kipi; Ui › COMPACT_W: kenar çubuğu incelir).
   İki yol, aynı sonuç:
   · DOKUNMATİK  sayfanın düzen genişliği büyütülür (meta viewport) — küçültmeyi tarayıcının kendisi yapar.
   · ÖTEKİLER    (masaüstü penceresi, Windows tablet, "masaüstü sitesi" kipi) kökte CSS `zoom`. Tarayıcı bu durumda fare / kutu ölçülerini ekran
                 pikseliyle, stilleri küçültülmüş pikselle verir; ikisi karışmasın diye ölçü okuyan tarayıcı işlevleri TEK YERDE (`readLocal`)
                 küçültülmüş piksele çevrilir — kodun geri kalanı ölçekten habersizdir, tarayıcının kendi yakınlaştırması gibi davranır.
   Ölçek 1 iken hiçbir şey değişmez. `--app-w / --app-h`: pencerenin ölçülmüş eni / boyu (stilde 100vw / 100vh yerine). */
const FIT_W = 1180, FIT_H = 620, MIN_SCALE = 0.84;
const scaleFor = (w: number, h: number) => { const f = Math.min(w / FIT_W, h / FIT_H); return f >= 1 ? 1 : Math.max(MIN_SCALE, Math.floor(f * 50) / 50); };
let uiZoom = 1, fitK = 1;
/** Küçük ekranda arayüzün o anki ölçeği (1 … MIN_SCALE; iki yolda da). Ekranda belli bir boyun altına inmemesi gereken yazı buna bölünür. */
export const appScale = (): number => fitK;
type Getter = (this: unknown) => number;
const rawGet = (o: object, k: string): Getter => { const g = Object.getOwnPropertyDescriptor(o, k)?.get as Getter | undefined; return g ? () => g.call(o) : () => (o as Record<string, number>)[k]; };
const rawW = rawGet(window, 'innerWidth'), rawH = rawGet(window, 'innerHeight');
let localReads = false;
/** Ölçü okuyan tarayıcı işlevleri ölçekli piksel döndürür (yalnız CSS `zoom` yolunda, ilk gerektiğinde bir kez kurulur). */
function readLocal(): void {
  if (localReads) return;
  localReads = true;
  const wrap = (o: object, k: string, f: (v: number) => number) => {
    const d = Object.getOwnPropertyDescriptor(o, k), g = d?.get as Getter | undefined;
    if (d && g) Object.defineProperty(o, k, { ...d, get(this: unknown) { const v = g.call(this ?? window); return uiZoom === 1 ? v : f(v); } });
  };
  const down = (v: number) => v / uiZoom;
  for (const P of [MouseEvent, PointerEvent, ...(typeof Touch === 'undefined' ? [] : [Touch])])
    for (const k of ['clientX', 'clientY', 'pageX', 'pageY', 'x', 'y', 'offsetX', 'offsetY', 'layerX', 'layerY', 'movementX', 'movementY']) wrap(P.prototype, k, down);
  wrap(window, 'innerWidth', v => Math.round(v / uiZoom)); wrap(window, 'innerHeight', v => Math.round(v / uiZoom));
  wrap(window, 'devicePixelRatio', v => v * uiZoom);
  const rect = (r: DOMRect) => (uiZoom === 1 ? r : new DOMRect(r.x / uiZoom, r.y / uiZoom, r.width / uiZoom, r.height / uiZoom));
  for (const P of [Element.prototype, Range.prototype]) { const f = P.getBoundingClientRect; P.getBoundingClientRect = function (this: Element & Range) { return rect(f.call(this)); }; }
  const at = document.elementFromPoint, all = document.elementsFromPoint;
  document.elementFromPoint = (x, y) => at.call(document, x * uiZoom, y * uiZoom);
  document.elementsFromPoint = (x, y) => all.call(document, x * uiZoom, y * uiZoom);
}
/** Tarayıcı kök `zoom`unu ölçünlü biçimde mi uyguluyor (kutu ölçüsü ekran pikseliyle mi geliyor)? Değilse ölçek hiç uygulanmaz. */
const zoomWorks = (() => {
  let ok: boolean | null = null;
  return () => {
    if (ok !== null) return ok;
    if (!('currentCSSZoom' in Element.prototype)) return (ok = false);
    const de = document.documentElement, t = document.createElement('div'), old = de.style.zoom;
    t.style.cssText = 'position:absolute;left:0;top:0;width:100px;height:1px';
    de.style.zoom = '0.8'; de.appendChild(t); ok = Math.abs(t.getBoundingClientRect().width - 80) < 1; t.remove(); de.style.zoom = old;
    return ok;
  };
})();
(function fitScreen() {
  const de = document.documentElement, meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]'), vv = window.visualViewport;
  const lock = (width: string, s: number) => `width=${width}, initial-scale=${s}, minimum-scale=${s}, maximum-scale=${s}, user-scalable=no`;
  let byMeta = !!meta && !!vv && !!window.matchMedia?.('(pointer: coarse)').matches, asked = 0, lastW = 0, check = 0;
  const typing = () => { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA)$/.test(a.tagName); };
  const vars = () => { de.style.setProperty('--app-w', `${window.innerWidth}px`); de.style.setProperty('--app-h', `${window.innerHeight}px`); de.toggleAttribute('data-short', window.innerHeight < 760); };
  const byZoom = () => {
    const w = rawW.call(window), h = rawH.call(window), z = scaleFor(w, h), s = z < 1 && zoomWorks() ? z : 1;
    if (s !== 1) readLocal();
    uiZoom = fitK = s; de.style.zoom = s === 1 ? '' : String(s);
    vars();
  };
  const fit = () => {
    if (!byMeta) { byZoom(); return; }
    // Cihazın gerçek ölçüsü: görünen en × sayfanın o anki ölçeği. Ekran klavyesi açılınca (en aynı, boy kısa) ölçek değişmez.
    const k = vv!.scale || 1, w = Math.round(vv!.width * k), h = Math.round(window.innerHeight * k);
    if (!(w === lastW && typing())) {
      lastW = w;
      const z = scaleFor(w, h), want = z === 1 ? 0 : Math.round(w / z);
      fitK = z;
      if (want !== asked) {
        asked = want;
        meta!.content = want ? lock(String(want), z) : lock('device-width', 1);
        window.clearTimeout(check);
        // Tarayıcı bu isteği dinlemediyse (masaüstü sitesi kipi) öteki yola geçilir.
        if (want) check = window.setTimeout(() => { if (Math.abs(window.innerWidth - want) <= want * 0.04) return; byMeta = false; meta!.content = lock('device-width', 1); byZoom(); window.dispatchEvent(new Event('resize')); }, 600);
      }
    }
    vars();
  };
  fit();
  // Bütün `resize` dinleyicilerinden ÖNCE çalışır (ilk kaydolan): onlar yeni ölçeği okur.
  window.addEventListener('resize', fit);
  // Sayfa hiçbir nedenle kaymış kalmasın (gizli taşmaya odaklanma, tablette klavyenin kapanması).
  const home = () => { if (window.scrollX || window.scrollY) window.scrollTo(0, 0); for (const el of [document.body, document.getElementById('root')]) if (el && (el.scrollTop || el.scrollLeft)) el.scrollTo(0, 0); };
  document.addEventListener('scroll', e => { if (!typing() && (e.target === document || e.target === document.body || (e.target as HTMLElement).id === 'root')) home(); }, true);
  document.addEventListener('focusout', () => window.setTimeout(() => { if (!typing()) home(); }, 120));
})();

/* ───────────────────────────── DOKUNMATİK EKRAN ─────────────────────────────
   Goker, 26 Ara 2026: "fareyle yapılan şeyleri dokunmatik ekranda da yapabileyim".
     tek dokunma            sol tık (önce imleç oraya "gelir": yalnız üzerine gelince hesaplanan önizleme / yakalama da çalışır)
     tek parmakla sürükleme görünümü döndürür (OrbitControls)
     iki parmak             kaydırır + yakınlaşır; bırakınca hiçbir şey SEÇİLMEZ
     basılı tutma           sağ tık: onay / yerleştir / modül menüsü (parmağın çevresinde halka dolar)
     çift dokunma           çift tık (iPad'de tarayıcı kendisi üretmeyebilir)
     düğmeye basılı tutma   ipucu yazısı (farede üzerine gelince çıkan)
     `draggable` öğe        basılı tut + sürükle (liste sıralama, katalog)
   Araçlar bunların hiçbirini bilmez: gerçek dokunma olayı durdurulur, yerine aynı yerde fare olayı üretilir. Yarım kalan basış, ekranın çok dışında
   (`FAR`) bırakılmış sayılarak iptal edilir — "oynamadan bırakıldı mı" diye bakan her araçta kendiliğinden çalışır. */
const HOLD_MS = 480, SLOP = 10, FAR = -99999;
/** `on`: son kullanılan parmak mı (yazılar ve durum çubuğu buna göre) · `shift`: durum çubuğundaki Shift tuşu basılı tutuluyor. */
export const useTouch = create<{ on: boolean; shift: boolean }>(() => ({ on: !!window.matchMedia?.('(pointer: coarse)').matches, shift: false }));
const markTouch = () => document.documentElement.toggleAttribute('data-touch', useTouch.getState().on);
markTouch(); useTouch.subscribe(markTouch);
const setTouch = (on: boolean) => { if (useTouch.getState().on !== on) useTouch.setState({ on }); };
/** Yönergeler fare diliyle yazılıdır; dokunmatikte parmak diline çevrilir. */
const WORDS: [RegExp, string][] = [[/Hold and drag/g, 'Drag'], [/Hold \+ drag/g, 'Drag'], [/ — Enter, or right-click in the 3D view/g, ''], [/Right-click/g, 'Press and hold'], [/right-click/g, 'press and hold'], [/Double-click/g, 'Double-tap'],
  [/double-click/g, 'double-tap'], [/right-drag/g, 'two fingers'], [/wheel to zoom/g, 'pinch to zoom'], [/\bClick\b/g, 'Tap'], [/\bclick\b/g, 'tap'], [/\bclicking\b/g, 'tapping'], [/follows the pointer/g, 'follows your finger']];
export function touchText(s: string): string { return useTouch.getState().on ? WORDS.reduce((t, [a, b]) => t.replace(a, b), s) : s; }
/** Aynısı, bileşen içinde (parmak ↔ fare değişince yazı da değişir). */
export function useTouchText(): (s: string) => string { useTouch(s => s.on); return touchText; }

/** Üretilen olay: konum ölçekli pikseldir, tarayıcıya ekran pikseli verilir. */
type Kind = 'touch' | 'mouse';
function fire(type: string, to: EventTarget, x: number, y: number, o: { id?: number; button?: number; buttons?: number; kind?: Kind; related?: DragEventInit; deltaY?: number } = {}): boolean {
  const at = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x * uiZoom, clientY: y * uiZoom, button: o.button ?? 0, buttons: o.buttons ?? 0 };
  const e = type.startsWith('pointer') ? new PointerEvent(type, { ...at, pointerId: o.id ?? 1, pointerType: o.kind ?? 'mouse', isPrimary: true })
    : type === 'wheel' ? new WheelEvent(type, { ...at, deltaY: o.deltaY ?? 0 }) : type.startsWith('drag') || type === 'drop' ? new DragEvent(type, { ...at, ...o.related }) : new MouseEvent(type, { ...at, detail: type === 'dblclick' ? 2 : 1 });
  return to.dispatchEvent(e);
}
/** Sağ tık: basma → bırakma → `contextmenu`. Bırakma kısa bir süre sonra: araçların basışta değişen hâli yerine otursun. */
function rightClick(to: Element, x: number, y: number, id = 1): void {
  fire('pointermove', to, x, y, { id });
  fire('pointerdown', to, x, y, { id, button: 2, buttons: 2 });
  window.setTimeout(() => { fire('pointerup', to, x, y, { id, button: 2 }); fire('contextmenu', to, x, y, { button: 2 }); }, 30);
}
const SURFACE = 'canvas,[data-touch-pad]';
const T = {
  pts: new Map<number, { x: number; y: number }>(), id: -1, el: null as Element | null, pad: null as Element | null, down: null as PointerEvent | null, x: 0, y: 0,
  mode: 'none' as 'none' | 'press' | 'held' | 'multi' | 'pinch' | 'drag', timer: 0, own: false, muteTill: 0, tap: null as { el: Element; x: number; y: number } | null,
  tap2: { t: 0, x: 0, y: 0 }, dblAt: 0, dist: 0, mid: { x: 0, y: 0 },
  dnd: null as { el: Element; data: DataTransfer; over: Element | null; ok: boolean; ghost: HTMLElement } | null,
};
let ring: HTMLElement | null = null, tip: HTMLElement | null = null;
const dropRing = () => { ring?.remove(); ring = null; };
const holdStop = () => { window.clearTimeout(T.timer); T.timer = 0; dropRing(); };
/** Basılı tutma sayacı. Ana iş parçacığı takıldıysa (ağır sahne) sayaç, sırada bekleyen "parmak kalktı" olayından önce ateşlenebilir ve kısa dokunuş
 *  basılı tutma sayılırdı: geç kalan sayaç kuyruğun boşalması için biraz daha bekler. */
function after(ms: number, run: () => void): void {
  const due = performance.now() + ms;
  T.timer = window.setTimeout(() => { if (performance.now() - due > 40) after(40, run); else run(); }, ms);
}
/** Bir nesne sürüklenmeye başladı / başlayabilir (ok, tutamak, yürüme): basılı tutma sağ tıka dönüşmesin. */
export function holdOff(): void { holdStop(); T.own = true; }
/** Son dokunulan yerde sağ tık (durum çubuğundaki "Press and hold" düğmesi). */
export function rightClickAgain(): void { const t = T.tap; if (t && t.el.isConnected) rightClick(t.el, t.x, t.y); }
function showRing(x: number, y: number): void {
  dropRing();
  ring = document.createElement('div'); ring.className = 'yago-hold';
  ring.style.left = `${x}px`; ring.style.top = `${y}px`;
  ring.innerHTML = '<svg viewBox="0 0 72 72"><circle cx="36" cy="36" r="32"/><circle cx="36" cy="36" r="32" pathLength="100"/></svg>';
  document.body.appendChild(ring);
}
function showTip(el: Element, text: string): void {
  tip?.remove();
  const r = el.getBoundingClientRect(); tip = document.createElement('div'); tip.className = 'yago-touch-tip'; tip.textContent = touchText(text);
  document.body.appendChild(tip);
  const w = tip.offsetWidth, h = tip.offsetHeight, up = r.bottom + 8 + h > window.innerHeight;
  tip.style.left = `${Math.max(6, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 6))}px`; tip.style.top = `${up ? Math.max(6, r.top - h - 8) : r.bottom + 8}px`;
}
const hideTip = (ms: number) => { const t = tip; if (t) window.setTimeout(() => { t.remove(); if (tip === t) tip = null; }, ms); };
const TEXT_IN = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]),textarea,[contenteditable=true]';
const eat = (e: Event) => { e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault(); };
const two = () => { const [a, b] = [...T.pts.values()]; return b ? { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, dist: Math.hypot(a.x - b.x, a.y - b.y) || 1 } : null; };

function onHold(): void {
  dropRing(); T.timer = 0;
  const e = T.down; if (!e || T.mode !== 'press' || T.own || T.pts.size !== 1) return;
  const { id, el, pad, x, y } = T;
  if (pad) {   // SAĞ TIK
    T.mode = 'held';
    fire('pointerup', el!, FAR, FAR, { id, kind: 'touch' });   // basış iptal: ne tık ne kamera sürüklemesi kalır
    try { navigator.vibrate?.(12); } catch { /* yok */ }
    T.tap = { el: el!, x, y };
    rightClick(el!, x, y, id);
    return;
  }
  if (e.defaultPrevented) return;                // öğenin kendi basılı tutma işi var
  const dr = el!.closest<HTMLElement>('[draggable=true]');
  if (dr) {   // SÜRÜKLE-BIRAK: tarayıcınınki dokunmada her yerde yok; aynı olaylar üretilir
    const data = new DataTransfer();
    fire('mousedown', dr, x, y, { buttons: 1 });
    if (!fire('dragstart', dr, x, y, { related: { dataTransfer: data } })) return;
    const r = dr.getBoundingClientRect(), ghost = dr.cloneNode(true) as HTMLElement;
    ghost.className += ' yago-touch-ghost'; ghost.style.width = `${Math.max(24, r.width)}px`; ghost.style.height = `${Math.max(24, r.height)}px`;
    document.body.appendChild(ghost);
    T.mode = 'drag'; T.dnd = { el: dr, data, over: null, ok: false, ghost }; dragOver(x, y);
    try { navigator.vibrate?.(12); } catch { /* yok */ }
    return;
  }
  const t = el!.closest<HTMLElement>('[title]');
  if (t?.title && !el!.closest(TEXT_IN)) { T.mode = 'held'; showTip(t, t.title); }
}
function dragOver(x: number, y: number): void {
  const d = T.dnd!; d.ghost.style.transform = `translate(${x}px,${y}px) translate(-50%,-120%)`;
  const el = document.elementFromPoint(x, y), related = { dataTransfer: d.data };
  if (d.over && d.over !== el) fire('dragleave', d.over, x, y, { related });
  if (el && d.over !== el) fire('dragenter', el, x, y, { related });
  d.over = el; d.ok = !!el && !fire('dragover', el, x, y, { related });
}
function dragEnd(drop: boolean): void {
  const d = T.dnd; if (!d) return;
  T.dnd = null; d.ghost.remove();
  const related = { dataTransfer: d.data };
  if (drop && d.ok && d.over) fire('drop', d.over, T.x, T.y, { related });
  fire('dragend', d.el, T.x, T.y, { related });
}
const onSurface = (e: PointerEvent | MouseEvent) => (e.target instanceof Element ? e.target.closest(SURFACE) : null);
const win = (type: string, f: (e: any) => void) => window.addEventListener(type, f, { capture: true, passive: false });   // eslint-disable-line @typescript-eslint/no-explicit-any
/** Durum çubuğundaki Shift tuşu açıkken gerçek olaylar Shift'li sayılır (parmakla çoklu seçim). */
const stickShift = (e: Event) => { if (useTouch.getState().shift && e.isTrusted && !(e.target as Element | null)?.closest?.('[data-yago-statusbar]')) Object.defineProperty(e, 'shiftKey', { value: true }); };

win('pointerdown', (e: PointerEvent) => {
  if (!e.isTrusted) return;
  setTouch(e.pointerType === 'touch'); stickShift(e);
  if (e.pointerType !== 'touch') return;
  T.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (T.pts.size === 1) {
    Object.assign(T, { id: e.pointerId, el: e.target as Element, pad: onSurface(e), down: e, x: e.clientX, y: e.clientY, mode: 'press', own: false, muteTill: 0 });
    hideTip(0); holdStop();
    if (T.pad) { fire('pointermove', T.el!, T.x, T.y, { id: T.id, kind: 'touch' }); after(160, () => { if (T.own) return; showRing(T.x, T.y); after(HOLD_MS - 160, onHold); }); }
    else after(HOLD_MS, onHold);
    return;
  }
  // İKİNCİ PARMAK
  if (T.mode === 'held' || T.mode === 'drag' || T.mode === 'pinch') { eat(e); return; }
  holdStop();
  if (T.mode !== 'press' || !T.pad) return;
  if (!T.pad.closest('[data-touch-pad]')) { if (T.own) return; T.mode = 'multi'; return; }   // 3B tuval: OrbitControls iki parmağı kendisi bilir
  // Kendi tekerlek / sağ tuş işleyen 2B alan: iki parmak = tekerlek + sağ tuşla kaydırma
  eat(e); T.mode = 'pinch';
  fire('pointerup', T.el!, FAR, FAR, { id: T.id, kind: 'touch' });
  const g = two()!; T.dist = g.dist; T.mid = g.mid;
  fire('pointerdown', T.el!, g.mid.x, g.mid.y, { id: T.id, button: 2, buttons: 2 });
});
win('pointermove', (e: PointerEvent) => {
  if (!e.isTrusted) return;
  stickShift(e);
  if (e.pointerType !== 'touch') { if (e.pointerType === 'mouse' && !T.pts.size && (e.movementX || e.movementY)) setTouch(false); return; }
  const p = T.pts.get(e.pointerId); if (!p) return;
  p.x = e.clientX; p.y = e.clientY;
  if (T.mode === 'held' || (T.mode === 'press' && T.el?.closest('.yago-tip'))) { eat(e); return; }   // değer kutusu: parmak titreyince araç "imleç gitti" sanmasın
  if (T.mode === 'drag') { eat(e); if (e.pointerId === T.id) { T.x = p.x; T.y = p.y; dragOver(p.x, p.y); } return; }
  if (T.mode === 'pinch') {
    eat(e);
    const g = two(); if (!g) return;
    fire('pointermove', T.el!, g.mid.x, g.mid.y, { id: T.id, buttons: 2 });
    while (g.dist > T.dist * 1.12) { T.dist *= 1.12; fire('wheel', T.el!, g.mid.x, g.mid.y, { deltaY: -100 }); }
    while (g.dist < T.dist / 1.12) { T.dist /= 1.12; fire('wheel', T.el!, g.mid.x, g.mid.y, { deltaY: 100 }); }
    T.mid = g.mid; return;
  }
  if (T.timer && e.pointerId === T.id && Math.hypot(p.x - T.x, p.y - T.y) > SLOP) holdStop();
});
const onLift = (e: PointerEvent) => {
  if (!e.isTrusted) return;
  stickShift(e);
  if (e.pointerType !== 'touch') return;
  // Sahne ağır çizilirken zamanlayıcı gecikir: parmağın gerçekten ne kadar basılı kaldığına bakılır.
  if (T.timer && T.pad && e.type === 'pointerup' && e.pointerId === T.id && T.down && e.timeStamp - T.down.timeStamp >= HOLD_MS) onHold();
  const had = T.pts.delete(e.pointerId), last = !T.pts.size, mode = T.mode; holdStop();
  if (!had) return;
  if (last) T.mode = 'none';
  // Aslında kısa bir dokunuştu (ipucu yine de açıldı): düğme çalışsın.
  if (mode === 'held' && !T.pad && T.down && e.timeStamp - T.down.timeStamp < HOLD_MS - 60) { hideTip(0); return; }
  if (mode === 'held') { eat(e); hideTip(1100); T.muteTill = performance.now() + 500; return; }
  if (mode === 'drag') { eat(e); if (last || e.pointerId === T.id) dragEnd(e.type === 'pointerup'); T.muteTill = performance.now() + 500; return; }
  if (mode === 'pinch') { eat(e); if (T.pts.size === 1) fire('pointerup', T.el!, FAR, FAR, { id: T.id, button: 2 }); T.muteTill = performance.now() + 500; return; }
  if (mode === 'multi') { eat(e); fire('pointerup', e.target ?? T.el!, FAR, FAR, { id: e.pointerId, kind: 'touch' }); T.muteTill = performance.now() + 500; return; }
  if (T.pad && e.type === 'pointerup' && Math.hypot(e.clientX - T.x, e.clientY - T.y) <= SLOP) T.tap = { el: T.el!, x: e.clientX, y: e.clientY };
};
win('pointerup', onLift); win('pointercancel', onLift);
win('click', (e: MouseEvent) => {
  if (!e.isTrusted) return;
  stickShift(e);
  if (!useTouch.getState().on) return;
  if (performance.now() < T.muteTill) { eat(e); return; }
  // Olayın kendi zamanı: ilk dokunuşun çizimi ağır sürse de iki dokunuş çift sayılır.
  const now = e.timeStamp, again = now - T.tap2.t < 380 && Math.hypot(e.clientX - T.tap2.x, e.clientY - T.tap2.y) < 26, el = e.target;
  T.tap2 = again ? { t: 0, x: 0, y: 0 } : { t: now, x: e.clientX, y: e.clientY };
  if (again && el) { const x = e.clientX, y = e.clientY; window.setTimeout(() => { if (T.dblAt < now) fire('dblclick', el, x, y); }, 60); }   // tarayıcı kendi çift tıkını yolladıysa bizimki yok
});
win('dblclick', (e: MouseEvent) => { if (e.isTrusted) { stickShift(e); T.dblAt = e.timeStamp; } });
win('contextmenu', (e: MouseEvent) => { if (e.isTrusted && useTouch.getState().on && !(e.target as Element).closest?.(TEXT_IN)) eat(e); });   // tarayıcının kendi basılı tutma menüsü
win('dragstart', (e: DragEvent) => { if (e.isTrusted && useTouch.getState().on) eat(e); });
// Kendi sürüklemesini yapan öğelerde sayfa / liste kaymaya kalkmasın (kayarsa tarayıcı dokunmayı iptal eder, sürükleme kopar).
win('touchmove', (e: TouchEvent) => { if (e.cancelable && (T.own || T.mode === 'held' || T.mode === 'drag' || T.mode === 'pinch' || (T.mode === 'press' && T.down?.defaultPrevented))) e.preventDefault(); });
{
  const grab = Element.prototype.setPointerCapture;
  Element.prototype.setPointerCapture = function (id: number) { if (T.pts.has(id)) T.own = true; return grab.call(this, id); };
  // Üretilen olayın işaretçisi o an ekranda olmayabilir (parmak kalktı): yakalamayı bırakmak hata sayılmasın — OrbitControls yarıda kalıyordu.
  const free = Element.prototype.releasePointerCapture;
  Element.prototype.releasePointerCapture = function (id: number) { if (this.hasPointerCapture(id)) free.call(this, id); };
}

/* EKRAN KLAVYESİ: çizim araçlarında ölçü doğrudan klavyeden yazılır (kutu yoktur). Klavyesiz tablette imleç yanındaki değer kutusuna dokununca
   sayı klavyesi açılır; yazılanlar tuş olarak araca gider. */
let pad: HTMLInputElement | null = null;
export function sendKey(key: string, to?: EventTarget | null): void {
  const code = key === 'Escape' || key === 'Enter' || key === 'Tab' || key === 'Backspace' || key === 'Delete' ? key : /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : '';
  (to ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true, composed: true }));
}
export function openKeys(): void {
  if (!pad) {
    pad = document.createElement('input');
    Object.assign(pad, { type: 'text', inputMode: 'decimal', autocomplete: 'off', className: 'yago-keys' });
    pad.setAttribute('aria-label', 'Value'); pad.setAttribute('enterkeyhint', 'done');
    pad.addEventListener('beforeinput', e => { const i = e as InputEvent; e.preventDefault(); if (i.inputType.startsWith('delete')) sendKey('Backspace'); else for (const c of i.data ?? '') sendKey(c); });
    pad.addEventListener('blur', () => { pad!.value = ' '; });
    document.body.appendChild(pad);
  }
  pad.value = ' '; pad.focus({ preventScroll: true }); pad.setSelectionRange(1, 1);
}

/* ───────────────────────────── BACKSPACE = ESC ─────────────────────────────
   Goker, 26 Ara 2026: "esc yerine backspace'e basınca da esc görevi görsün, bazı tablet klavyelerinde esc yok". Yazı yazılan kutuda ve araca yazılmış
   bir değer varken Backspace karakter siler; silinecek bir şey yoksa Esc'tir. Sahnenin üstündeki değer kutusunda (ok, ölçü) kutu boşsa yine Esc. */
/** Backspace'in o an kendi işi olan yerler (yazılmış değer, geri alınacak duvar noktası). */
export const backspaceBusy = new Set<() => boolean>();
win('keydown', (e: KeyboardEvent) => {
  if (e.target === pad && pad) {   // ekran klavyesi: Enter / Esc / Tab tuşları araca; harfler `beforeinput`tan gelir
    if (['Enter', 'Escape', 'Tab'].includes(e.key)) { eat(e); if (e.key !== 'Tab') pad.blur(); sendKey(e.key); } else e.stopImmediatePropagation();
    return;
  }
  if (e.key !== 'Backspace' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  const t = e.target as HTMLElement | null, box = t?.closest?.<HTMLInputElement>(TEXT_IN);
  if (box) {
    if (e.repeat || box.value || !(box.closest('[data-esc-empty]') || overScene(box))) return;
  } else { for (const busy of backspaceBusy) if (busy()) return; }
  eat(e);
  if (!e.repeat) sendKey('Escape', t);
});
/** Tuvalin üstüne konmuş kutu mu (drei Html: tuvali taşıyan kabın kardeşi). */
function overScene(el: Element): boolean { for (let a = el.parentElement; a; a = a.parentElement) if (a.parentElement && [...a.parentElement.children].some(c => c.tagName === 'CANVAS' || c.firstElementChild?.tagName === 'CANVAS')) return true; return false; }
