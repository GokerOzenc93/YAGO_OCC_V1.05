import { create, createStore, useStore, type StateCreator, type StoreApi, type UseBoundStore } from 'zustand';
import { useTouch } from '../Input';
import { useShallow } from 'zustand/react/shallow';
import * as THREE from 'three';
import { type AxisDir, type Vec3, type LegRule, type LegFifth } from './Geometry';
import type { PlinthSet, PlinthPick } from './PlinthService';
import { useDraft, type PtBind, type Shape2 } from './Draft';

export interface FaceDescriptor {
  normal: [number, number, number];
  normalizedCenter: [number, number, number];
  area: number;
  isCurved?: boolean;
  axisDirection?: 'x+' | 'x-' | 'y+' | 'y-' | 'z+' | 'z-' | null;
  axisPosition?: number;
}

/** Çizim adımı (Geometry.applySketchFeatures): hedefin bir yüzüne bağlı 2B profil — çıkarılır (cut) ya da şekli verilir (shape).
 *  n / u: yüzün dış normali ve çizim X ekseni, gövde-yerel (panelde dönüş adımları geri alınmış → sonradan eklenen dönüş çizimi taşır).
 *  inset: yüzün en dış düzlemden derinliği. anchor: yüz kutusunda çapa, shapes ona göre. stretch: yüzle ölçeklen (baseSize). depth null = boydan boya. */
export interface SketchFeature {
  id: string; name: string; timestamp: number;
  op: 'cut' | 'shape'; depth: number | null;
  n: Vec3; u: Vec3; inset: number;
  anchor: [number, number]; stretch: [boolean, boolean]; baseSize: [number, number];
  shapes: Shape2[];
  /** Parametric kip (`mode: 'points'`): çapa / uzama kullanılmaz; shapes yüz çerçevesinde, her kontrol noktası kendi X / Y bağıyla çözülür
   *  (pts[nesne][nokta]). radii: daire yarıçap formülü. */
  mode?: 'points'; pts?: PtBind[][]; radii?: (string | null)[];
  /** Kenar ölçüleri (Parametric): dims[nesne][kenar] = uzunluk / yarıçap ifadesi (sıra = Draft.segsOf); nokta bağlarından SONRA çözülür.
   *  pin: sabit nokta [nesne, kontrol noktası] (yoksa yüz orijinine en yakın köşe).
   *  fit: profil GÖVDEYİ sürer — gövdenin o yüzdeki iki ölçüsü profilin dış kutusudur (Geometry.fitDrivenBody). */
  dims?: ((string | null)[] | null)[]; pin?: [number, number] | null; fit?: boolean;
  /** Tasarım yönleri (radyan; yalnız çözümün çizildiği yönden saptırdığı kenarlar — Draft.AngList). */
  angs?: ((number | null)[] | null)[];
  /** Referans (yardımcı) çizgiler: katıyı ETKİLEMEZ, adım düzenlemeye açılınca geri gelir; gpts = nokta bağları (yüz büyüyünce onlar da uyar). */
  guides?: Shape2[]; gpts?: PtBind[][];
  /** Çizgi kimlikleri (sıra = shapes): kapak formunda bir işlem çizimin yalnız bazı çizgilerine bağlanabilir (DoorForms.FormOp.lines). */
  ids?: string[];
}

export interface VirtualFace {
  id: string; shapeId: string;
  normal: [number, number, number];
  center: [number, number, number];
  vertices: [number, number, number][];
  description: string; hasPanel: boolean;
  /** VF = tıklanan yüz bileşeninin konturu; resize'da yüz eşlemesiyle güncellenir. */
  parentFaceShape?: boolean;
  faceGroupDescriptor?: FaceDescriptor;
  /** Yakalama anında bu yüzeye değen kardeş panel id'leri (geometri canlı okunur). */
  touchingSiblingIds?: string[];
  /** Kardeş ayak izine göre değişmez taraf (±1); stored-wins birleşir. */
  sideRelations?: Record<string, number>;
  /** Açıkken panel serbest bölgenin tam (L/U/çentikli) şeklini alır ve sırada önce gelen kardeşlerin çizimle açılan boşluklarına uzar
   *  (PanelEngine.fillSketchPockets). İç panelde (raf / dikme) yalnız ikincisi. */
  fitFaceShape?: boolean;
  /** Eğri yüz paneli: yüzeyin içe kalınlaştırılmışı (PanelEngine.curvedPanelSolid). vertices = kiriş dörtgeni, normal = ortalama, center = tık.
   *  Bölge çözümüne girmez; komşularıyla katı düzeyinde sıraya göre kesişir. */
  curved?: boolean;
  /** Eğri yüz paneli ZİNCİRİ kaplar: tıklanan eğri yüz + teğet süren eğri komşuları + aralarındaki düz parçalar (DoorService.curvedChainAt).
   *  Yalnız yeni yerleşen panele yazılır — eski dosyadaki eğri panel kendi yüzeyinde kalır (yan yana duran iki panel üst üste binmesin). */
  chain?: boolean;
  /** İç panel (raf/dikme/kapak): konumu grup çözücüsü yazar; regen'de yüz eşlemesine girmez. */
  interior?: boolean;
  groupId?: string;
  groupIndex?: number;
  /** Kapak sınırı: kapak adayları bu panelin kenarlarından kurulur. */
  doorBound?: boolean;
  /** Arkalık sınırı: arkalık adayları bu panelin kenarlarından kurulur; arkalık bu panelde (ref ile) bölünür. */
  backBound?: boolean;
  /** @deprecated Eski "arkalığı böl" bayrağı — okunursa backBound sayılır (bkz. BackService.vfBackBound). */
  splitBack?: boolean;
  /** Kapak üyesi (interior=true; geometriyi DoorService yazar). */
  doorGroupId?: string;
  doorIndex?: number;
  /** Eğri yüzü izleyen kapak üyesi: yüzeyin açınımındaki yeri (s = yay boyu, w = süpürme ekseninde); vertices = kiriş dörtgeni. */
  doorSpan?: { s0: number; s1: number; w0: number; w1: number };
  /** Arkalık üyesi (interior=true; geometriyi BackService yazar). */
  backGroupId?: string;
  backIndex?: number;
  /** Üst üste panel: VF düzlemi gövde yüzünün `stackDepth` mm içinde; `stackBaseVfId` = alttaki panel (bölge çözümünde yok sayılır). */
  stackDepth?: number;
  stackBaseVfId?: string;
  /** Taban EĞİMLİ/dönmüşse VF düzlemi tabanın iç BÜYÜK yüzüdür; regen konturu tabanın güncel geometrisinden okur. */
  stackOnPanel?: boolean;
  /** Arkalığın önü: `stackDepth` her regen'de arkalık + önündeki katmanlardan yeniden okunur (backStackAt). */
  stackOnBack?: boolean;
  /** HIZLI GÖVDE parçası (üst / sol / sağ / alt / baza / arka baza): ayarlar gövdede saklanır, yeniden uygulamada aynı VF güncellenir. */
  quickBody?: QuickBodyPart;
  /** ÇEKMECE KASASI parçası (DrawerService): sol / sağ yan · ön · arka. Ayarlar gövdede (`parameters.drawerBox`); yeniden kurulumda aynı VF
   *  güncellenir, rolü (Drawer left side …) buradan gelir. Taban arkalık grubudur (BackGroup.drawerBottom). */
  drawerPart?: DrawerPartKey;
  /** KERTİK PANELİ (NotchService): kolonu / kirişi dönen panel. `id` = mekândaki engel, `face` = boşluğun yüzü (eksen + yön). Engel taşınınca /
   *  seçenek değişince aynı VF yerinde güncellenir; rolü (Column side · Column front · Beam front · Beam horizontal) buradan gelir. */
  notch?: { id: string; face: 'x-' | 'x+' | 'y-' | 'y+' | 'z-' | 'z+' };
  /** EĞİMLİ ARKA YÜZDEKİ ARKALIK (BackService › EĞİMLİ ARKA YÜZ): arkalık grubu değil, eğimli arka yüzün kendi düzleminde çözülen ince panel —
   *  bölgesi gövde paneli gibi çözülür (sıra kuralı aynı), kalınlığı buradan. `quick` = hızlı gövdenin kurduğu (yeniden uygulamada yerinde kalır). */
  slopedBack?: { thickness: number; quick?: boolean };
  /** Baza ayağı seti yer tutucusu: paneli yok; sıradaki yeri basan / basılan ilişkisini belirler. */
  plinthId?: string;
  /** AYAĞIN ÜSTÜ: `stackDepth` her regen'de setin üst yüzünden yeniden okunur (set yükselince panel onunla gider). */
  stackOnPlinthId?: string;
  /** Kayıt şeridi (hızlı gövde yatay kaydı): serbest bölge yüz konturunun `n` yönlü kenarından `setback`..`setback+size` şeride kırpılır;
   *  kenar her regen'de yeniden bulunur → gövde ölçüsü değişince kayıt izler. */
  railStrip?: RailStripSpec;
  /** Dikey kayıt iç köşe uzatması: bölge `dir` ucundan uzatılır; `band` = levhanın plan bandı (VF düzleminden [lo, hi]). */
  railExt?: Array<RailExt & { band: [number, number] }>;
  /** HIZLI GÖVDE DOĞAL KURALI — BANT: şablonun "ayak kadar yukarıda biter / baza yüksekliği / dikey kayıt yüksekliği" kuralı panele taşıma ya da
   *  extrude ADIMI olarak yazılmaz; çözülen bölge her regen'de bu banda kırpılır (Geometry.applyQuickBand). Sıra değişince kural yeni bölgeye
   *  uygulanır, eski varsayım üstüne eklenmez. */
  quickBand?: QuickBand;
  /** HIZLI GÖVDE DOĞAL KURALI — UÇLAR: panel uç değerleri (cfg.ext) ve paneli geçen kaydın köşe payı; çözülen bölgenin o ucu `amount`
   *  kadar uzar (+) / kısalır (−) (Geometry.applyQuickEdges). */
  quickEdges?: QuickEdge[];
  /** KÖŞE UÇLARI (PanelGroupService › KÖŞE DEĞİŞTİRME): yalnız sıranın tek başına veremediği köşede yazılır (Geometry.applyCornerEnds). */
  cornerEnds?: CornerEnd[];
  /** BÖLGE KUTUSU (kertik paneli): çözülen bölge her regen'de bu gövde-yerel kutuya kırpılır (Geometry.applyRegionClip), uç kurallarından önce.
   *  Sınırsız eksen ±Infinity yerine büyük sayıyla yazılır (JSON). */
  regionClip?: { min: [number, number, number]; max: [number, number, number] };
  /** PANEL TİPİ (elle seçilmiş); yoksa konumdan otomatik bulunur (ConnectorService.panelTypeOf). */
  panelType?: PanelTypeId;
  /** BAĞLAYICI SETİ (elle seçilmiş, grup başına): set kimliği · null = bu panelde o grubun bağlayıcısı yok. Yoksa raf / dikme grubunun seçimi,
   *  o da yoksa grubun varsayılan seti (ConnectorService.panelSetOf). */
  connectorSets?: Partial<Record<ConnectorGroup, string | null>>;
  /** DELİK YÜZÜ (elle, panelin bütün bağlayıcılı kenarları için): false = tipin varsayılan (görünmeyen) yüzü · true = öteki geniş yüz. Yoksa
   *  raf / dikme grubunun seçimi, o da yoksa panel tipinin kenar ayarı (EdgeConnectorRule.flipFace). */
  connectorFlip?: boolean;
  /** KENAR ÖZELİNDE (elle): o kenarın seti (kimlik · null = o kenarda bağlayıcı yok) ve / veya delik yüzü. Panel genelindeki seçimi
   *  (connectorSets / connectorFlip) o kenar için ezer; panel genelinde yeni seçim yapılınca ilgili kenar kayıtları silinir. */
  connectorEdges?: Partial<Record<PanelEdgeDir, { set?: string | null; flip?: boolean }>>;
  /** KENAR BANDI (elle, kenar rolü başına): bant kalınlığı mm · 0 = bu kenarda bant yok. Kayıt varsa tipin kuralını VE birleşim kuralını
   *  ("iki panelin birleştiği kenara bant atılmaz") ezer; yoksa kenar kuralı izler (ConnectorService.panelBanding). */
  edgeBands?: Partial<Record<PanelEdgeDir, number>>;
  /** SONRADAN BÖLÜNMÜŞ PANELİN PARÇASI (ModuleTools › Panel bölme): parça kendi satırı / sırası / adımları olan sıradan bir paneldir; bölgesi (eğri panelde
   *  katısı) bütün panel gibi çözülür, sonra `spans` ile kendi payına kırpılır. Aynı `root`u taşıyan parçalar birbirini damgalamaz / kesmez. */
  split?: PanelSplit;
  /** Sonradan bükülmüş düz panel (bkz. PanelBend). Panele `parameters.curved` yazılır: komşuları onu eğri panel gibi görür. */
  bend?: PanelBend;
  /** (motor yazar; düz panel) Bölünmemiş bölge · parçayı ayıran çizgiler (`n` = kalan taraf) · her açıklığın ölçüldüğü aralık. */
  splitRegen?: { whole: Vec3[]; lines: Array<{ p: Vec3; n: Vec3 }>; ranges: Array<[number, number]> };
}
/** Kesim yeri: GÖVDE YÜZÜNÜN o yöndeki `from` ucundan `at` mm (düz panel: yüzün sınır dikdörtgeni · eğri panel: kesit çizgisinin ucu / yüzün
 *  süpürme eksenindeki ucu). Panelin kendi ucundan değil: parçaların sıradaki yeri farklı olsa da kesim hepsinde aynı yerdedir; gövde ölçüsü
 *  değişince kesim o uca bağlı kalır. */
export interface SplitAt { from: 'min' | 'max'; at: number }
/** Parçanın bir yöndeki payı. `dir`: düz panelde düzlem-içi birim yön (gövde-yerel, panelin adımsız çerçevesinde) · eğri panelde 'arc' = yay
 *  boyu (kesit çizgisi boyunca, kesim yüzeye dik) / 'sweep' = süpürme ekseni. `lo` / `hi` yoksa parça o uçta panelin kendi kenarına kadardır. */
export interface SplitSpan { dir: Vec3 | 'arc' | 'sweep'; lo?: SplitAt; hi?: SplitAt }
/** `root` = bölünen panelin kimliği (parçaların ortak anahtarı) · `seed` = bölünmemiş bölgenin tohumu (bütün parçalar aynı bölgeyi çözer). */
export interface PanelSplit { root: string; seed: Vec3; spans: SplitSpan[] }
/** SONRADAN BÜKÜLEN DÜZ PANEL (ModuleTools › Panel bükme; motor: PanelEngine.bendPanel). Panel düz çözülür (bölgesi, adımları, ölçüsü düz
 *  paneldeki gibi), katısı son anda kesit çizgisine göre bükülür; UÇLARI YERİNDE KALIR, kesim (açınım) boyu uzar.
 *  `dir` = büküm yönü: panelin adımsız düzleminde, gövde-yerel birim yön (baskın bileşeni +) — kesit çizgisi bu yönde ilerler.
 *  YAY (nokta seç + çek): `at` = büküm noktasının panelin o yöndeki ucundan yeri (mm; 'mid' = tam orta, panel uzasa da ortada kalır),
 *  `pull` = noktanın çekildiği ölçü (mm; + panelin dış yüzü yönünde = vf.normal). Panel iki ucundan ve o noktadan geçen yaydır.
 *  ÇİZİM (Sketch ile): `shapes` = kesit çizgisi (x = panelin alt ucundan `dir` boyunca mm, y = dış yüzden vf.normal yönünde mm); `len` =
 *  çizildiği andaki panel boyu — boy değişince çizim orantıyla büyür.
 *  BÖLÜNMÜŞ bükülmüş panel: parçalar AYNI kesit çizgisini paylaşır — `of` varsa çizgi parçanın değil BÖLÜNMEMİŞ panelin boyuncadır
 *  (`of.lo` / `of.hi` = bölünürken panelin o yöndeki ucunun bölge ucundan taşması, mm); parçanın kendi ucu sonradan kısalsa da yay değişmez.
 *  ADIMLAR: `pts` = REFERANS NOKTALARI, her biri bir büküm adımı. Panel iki ucundan ve bütün noktalardan
 *  geçen kesintisiz (teğet sürekli) yay zinciridir; büküm SEÇİLEN YERDEN itilir: tepe / çukur olan noktada bombe tam oradadır (PanelEngine ›
 *  bendPath). Noktanın `pull`'u DÜZ panelden uzaklığıdır (öteki noktalar yerinde kalır).
 *  Eski kayıt (`at` + `pull`, `pts` yok) tek nokta olarak okunur. */
export interface BendPoint { from: 'min' | 'max' | 'mid'; at: number; pull: number }
export interface PanelBend { dir: Vec3; at?: { from: 'min' | 'max' | 'mid'; at: number }; pull?: number; pts?: BendPoint[]; shapes?: Shape2[]; len?: number; of?: { lo: number; hi: number };
  /** YALNIZ ÇÖZÜLMÜŞ bükümde (PanelEngine.bentVfOf; VF'ye yazılmaz): bu panel bükülmüş bir panelin ÜSTÜNE yaslanır ve onun çizgisini izler —
   *  çizginin gövde-yerel aralığı (`x0` … `x1`, büküm yönünde) ve o panelin düz dış yüzünün düzlemi (`h`, dış normal yönünde). */
  ride?: { x0: number; x1: number; h: number } }
/** BÜKÜM ADIMI (panelin adım listesindeki satır): yeri (`at`: ucundan mm ya da 'mid'), düz panelden uzaklığı (`pull`; null = çizimle bükülmüş). */
export interface BendStep { key: string; at: string; pull: number | null; title: string }
/** Adım listesi (Assembly › PanelSteps) ↔ araç (ModuleTools › BÜKÜM ADIMLARI) köprüsü. Assembly ModuleTools'u içe AKTARAMAZ (Scene ↔ Assembly ↔
 *  ModuleTools döngüsünde modül sırası bozulur: "Cannot access SCENE_EX before initialization") → işlevleri ModuleTools yüklenince buraya yazar.
 *  `set`: adımın ölçüsü (null = adımı sil; dönen metin = neden olmadı) · `draw`: çizimle bükülmüş panelin çizimini açar. */
export const bendSteps: {
  of: (vf: VirtualFace | undefined | null) => BendStep[]; set: (panelId: string, key: string, pull: number | null) => Promise<string | null>; draw: (panelId: string) => string | null;
} = { of: () => [], set: async () => null, draw: () => null };
/** Bölge bandı: `n` = bandın bağlı olduğu uç (gövde-yerel birim yön). Uç, `from` 'contour' ise yüz konturunun, 'region' ise çözülen bölgenin
 *  `n` ucudur; bant oradan `skip` mm içeride başlar, `size` mm sürer (yoksa bölgenin öbür ucuna kadar). Bant yalnız kırpar, uzatmaz. */
export interface QuickBand { n: Vec3; from: 'contour' | 'region'; skip: number; size?: number }
/** Bölge ucu ayarı: `dir` = uç yönü (gövde-yerel birim yön), `amount` mm (+ uzatır, − kısaltır). */
export interface QuickEdge { dir: Vec3; amount: number }
/** Panelin `dir` ucu `at` panelinde (VF kimliği) biter: `pass` = onun dış yüzünde (köşeden geçer) · yoksa iç yüzünde (ona dayanır). Yeri her
 *  regen'de o panelden okunur; o panel silindiyse kayıt etkisizdir. */
export interface CornerEnd { dir: Vec3; at: string; pass: boolean }
/** İç köşe uzatmasının hedefi: dış normali `n` olan gövde yüzü; uzatma o düzlemden `depth` önce biter. Her regen'de yeniden ölçülür. */
export interface RailExtTarget { n: Vec3; depth: number }
/** Kayıt ucu uzatması: `dir` kenar boyunca o uca doğru birim yön, `amount` mm (kuruluşta ölçülen; `to` yoksa sabit). */
export interface RailExt { dir: Vec3; amount: number; to?: RailExtTarget }
/** Kayıt şeridi: `n` = bağlı kenarın düzlem-içi DIŞ normali (gövde-yerel, yatay); `ext` = kenarın uçlarında uzatma (iç köşede). */
export interface RailStripSpec { n: Vec3; setback: number; size: number; ext?: RailExt[] }

/** Kapak kenar referansı: bir sınır panelinin VF'si ya da gövde kutusunun kenarı. */
export interface DoorBoundRef { vfId?: string; body?: boolean }
export interface DoorBounds { uMin: DoorBoundRef; uMax: DoorBoundRef; vMin: DoorBoundRef; vMax: DoorBoundRef }
/** Kapak düzlemindeki dikdörtgen (gövde-yerel u/v) + kapak ÖN yüzünün düzlem koordinatı (kapak ekseninde). */
export interface DoorRect { u0: number; u1: number; v0: number; v1: number; front: number }
/** Kapak adayı: tıklanan gövde yüzü düzleminde sınır paneli kenarlarından kurulan iç/dış dikdörtgen; alan büyükten küçüğe. */
export interface DoorPick {
  key: string; axis: 0 | 1 | 2; side: 1 | -1; bounds: DoorBounds;
  /** Seçildiği ön yüzün kutusu (gövde-yerel): L köşe dolabında çentik yüzü kutudan dar ve içerde. */
  faceBox?: CavityBox;
  inner: DoorRect; outer: DoorRect; area: number;
  /** Kapak düzleminin derinlik referansı + aynı dikdörtgendeki sırası. */
  depth: DoorBoundRef;
  boundPanelCount: number;
  /** Açılı derinlik referansında panelin dönüşü (gövde-yerel Matrix4); inner/outer bu çerçevededir. Düz referansta yok. */
  rot?: number[];
  /** Tıklanan nokta (u,v): açılı sınır panelinde kapağın hangi tarafta kalacağını belirler. */
  at?: [number, number];
  /** EĞRİ ön yüze tıklandı (bkz. DoorCurve): inner / outer yüzeyin AÇINIMINDA ölçülür. */
  curve?: DoorCurve;
}
/** EĞRİ YÜZDE KAPAK (DoorService › EĞRİ YÜZ): grup gövdenin bombeli / S / yuvarlak ön yüzünü İZLER. Kapak alanı yüzeyin açınımıdır — `ca` ekseninde
 *  ölçü yay boyu (mm), öbür eksende süpürme ekseni (`e`) boyunca gerçek koordinat. `at` = tıklanan nokta, gövde kutusuna oranlı (0..1): yüz her
 *  üretimde oradan yeniden bulunur (gövde ölçüsü / çizimi değişince kapak yüzle gider). */
export interface DoorCurve {
  e: 0 | 1 | 2; ca: 'u' | 'v'; at: [number, number, number];
  /** yay boyunun arttığı yön: ilerleme yönü × dış normal işareti (çıpa kaysa da açınım aynalanmaz) */ hand: 1 | -1;
  /** kesit çizgisi eğrinin teğet süren DÜZ devamını da kapsar (eğriden kısa düz parça; yoksa yalnız eğri yüzler) */ flats?: boolean;
}
/** Kapak ağacı: leaf = kapak; split = u / v eksende çocuklar (sizes + n−1 gaps). Çocuklar + aralar = düğüm alanı (bölmek üstü değiştirmez).
 *  Üye sırası = DFS yaprak sırası; double / fold iki üye verir. */
export type DoorNode =
  | { id: string; kind: 'leaf'; type: DoorType; leafSplit?: DoorLeafSplit }
  | {
    id: string; kind: 'split'; axis: 'u' | 'v'; sizes: GapSpec[]; gaps: number[]; children: DoorNode[];
    /** SPACING: hedef parça ölçüsü (mm); parça sayısı her çözümde alandan türetilir. Sayı elle girilince kalkar. */
    targetSize?: number;
    /** Derz bağı: k. derz her çözümde bağlı dikme / rafın güncel konumundan türetilir ('center' / 'min' / 'max'). */
    refs?: Record<number, DoorJointRef>;
  };
/** Derz bağı (KAPAK levhayı izler): bağlı levhanın VF id'si + derzin levhaya göre konumu. */
export interface DoorJointRef { vfId: string; align: DoorAlign }
/** Kapak derzine bağ (LEVHA kapağı izler — PanelGroup.doorBond): kapak grubu + bölme + derz sırası + hiza (+ üye). */
export interface DoorBond { doorGroupId: string; splitId: string; k: number; align: DoorAlign; member?: number }
export interface DoorEdgeGaps { uMin: number; uMax: number; vMin: number; vMax: number }
/** KAPAK GRUBU: dikdörtgen her rebuild'de sınır referanslarından yeniden çözülür; ağaç ölçüleri ona göre dağıtılır. */
export interface DoorGroup {
  id: string; shapeId: string;
  /** Bu levhayı KESEN, kenar sınırı olmayan açılı panellerin VF'leri. Yazılmamışsa sahnedeki açılı sınır panellerinin hepsi (levha onların arasına
   *  yerleştirilmiştir); bir panel SONRADAN döndürülürken o anki küme dondurulur (Geometry.freezeCutters) — önünden geçtiği dikme döndü diye kapak yarılmaz. */
  cutBy?: string[];
  axis: 0 | 1 | 2; side: 1 | -1;
  /** Seçildiği ön yüzün köşe kutusu (bkz. DoorPick.faceBox); yoksa gövde kutusu. */
  faceBox?: CavityBox;
  /** Eğri yüzü izleyen grup: `rect` ve ağaç yüzeyin açınımındadır (bkz. DoorCurve). */
  curve?: DoorCurve;
  /** 'outer' = dış kapak (panel kalınlıklarının dışından, önde); 'inner' = iç kapak (panellerin arasına, önü panellerle hizalı). */
  placement: 'outer' | 'inner';
  bounds: DoorBounds;
  /** Kapak düzlemi bu sınır panelinin ön yüzündedir. Yoksa outer = en öndeki, inner = en içerdeki sınır panelinin önü. */
  depthRef?: DoorBoundRef;
  /** GERİ ÇEKME (mm): kapak düzlemi referansın önünden bu kadar İÇERİDE — iç çekmece bölmesinde önleri belirleyen parça yokken (boşluksuz
   *  bölme) önler menteşeli kapağın arkasında kalsın diye. */
  setback?: number;
  rect: DoorRect;
  /** Bölme ağacı (kök = tüm kapak alanı − kenar boşlukları). */
  tree: DoorNode;
  edgeGaps: DoorEdgeGaps;
  /** Varsayılan kapak boşluğu (mm): yeni bölmede doğan aralar ve kanat araları bununla. */
  gap: number;
  /** Yarım binme: işaretli kenarda kapak sınır panelinin kalınlık ortasına gider (yalnız dış kapak, panel gerideyken). */
  halfOverlay?: { uMin?: boolean; uMax?: boolean; vMin?: boolean; vMax?: boolean };
  /** HİÇ BİNMEME: işaretli kenarda kapak sınır panelinin İÇ yüzünde biter; halfOverlay ile birlikte işaretlenmez. */
  noOverlay?: { uMin?: boolean; uMax?: boolean; vMin?: boolean; vMax?: boolean };
  /** ÇIPA (u,v): dönmüş sınır panelinde kapak alanı çıpanın tarafına kırpılır (rectByCuts). Yoksa merkez. */
  anchor?: [number, number];
  /** Eski kayıt: okunmaz, syncDoorGroups siler (derz bağı DoorNode.refs'te). */
  panelAlign?: Record<string, DoorAlign>;
  thickness: number;
  /** Üye VF id'leri: ağacın DFS yaprak sırası, double/fold yaprakta kanatlar ardışık. Üye i ↔ VF.doorIndex = i. */
  memberVfIds: string[];
  /** MENTEŞE SETİ (HardwareService): alan yok = kütüphanenin VARSAYILAN seti (kapakla birlikte kendiliğinden gelir) · kimlik = o set · null = menteşe yok. */
  hingeSetId?: string | null;
  /** Kapak başına ELLE menteşe ayarı: anahtar `${yaprak}:${kanat}`; kaydı olmayan kapak setten gelir (tür, menteşe, adet, yerler, frenli). */
  hinges?: Record<string, DoorHingeSpec>;
  /** KALKAR KAPAK MEKANİZMASI — yaprak başına ELLE ayar (anahtar = yaprak kimliği); kaydı olmayan kalkar / katlanır kapak kütüphanenin o tipe
   *  varsayılan mekanizmasıyla gelir (HardwareService › bodyLifts). */
  lifts?: Record<string, DoorLiftSpec>;
  /** KULP (HardwareService › KULPLAR): alan yok = SAHNENİN kulpu (yoksa kulpsuz) · kimlik = o kulp · null = kulp yok. */
  handleId?: string | null;
  /** Menteşe tarafındaki kulp noktaları da seçilebilsin (kartta "All points"). */
  handleAll?: boolean;
  /** Kapak başına kulp ayarı (sayı · noktalar · başka kulp): anahtar `${yaprak}:${kanat}`; kaydı olmayan kapak 1 kulp, kendiliğinden noktada. */
  handles?: Record<string, DoorHandleSpec>;
  /** İÇ ÇEKMECE BÖLMESİ (DrawerService.placeDrawerBay): bu grup bölmenin çekmece önleridir (klapa); ayar + bölmeyi kuran parça grupları
   *  (dikme / kapama / ilave kabin panelleri) + hacmin çıpası (yeniden kurulumda aynı hacim bulunur). */
  bay?: { config: DrawerBayConfig; partGroupIds: string[]; seed: [number, number, number]; arrow: { axis: 0 | 1 | 2; facing: 1 | -1 }; axis: 0 | 1 | 2; /** seçilen hacmin kutusu (gövde-yerel) */ box: CavityBox;
    /** PARÇA ANAHTARI → grup (yerinde revizyon: aynı anahtarın satırı / paneli korunur, yalnız ölçüsü değişir) · anahtar → son kurulan kutu
     *  [x0, x1, y0, y1, z0, z1] (hacmin ölçüsünde; sihirbazın "ne değişti" listesi bununla karşılaştırır). Eski kayıtlarda yok → tam yeniden kurulum. */
    partIds?: Record<string, string>; partBoxes?: Record<string, number[]> };
  name?: string;
  createdAt: number;
}
/* ───────── İÇ ÇEKMECE BÖLMESİ — hacimden çekmece ─────────
   Menteşeli kapağın arkasındaki hacme çekmece: ray dolabın yanına değil, menteşe payı kadar içeride duran DİKMEYE (ya da İLAVE KABİNE) bağlanır;
   dikme ile yan panel arasında kalan boşluğu KAPAMA kapatır. Parçalar sıradan dikme / raf gruplarıdır (rolleri Panel rules › Inner drawers);
   çekmece önleri iç kapak grubudur (DoorGroup.bay). */
/** MENTEŞE PAYINI NE VERİR: upright = boşluk olan yana dikme · cabinet = ilave kabin (iki yan + üst / alt). Boşluğun yanı ayrı seçilir (BaySides). */
export type BayMode = 'upright' | 'cabinet';
/** BOŞLUK HANGİ YANDA (önden bakışa göre): sol · sağ · iki yan · yok. Dikmede dikme yalnız
 *  boşluklu yanda durur; ilave kabinde kabinin yanı boşluksuz yanda dolabın yanına yaslanır. */
export type BaySides = 'left' | 'right' | 'both' | 'none';
/** KAPAMANIN YERİ (kapamalı yanların hepsinde): between = dikme ile yan panelin ARASINA girer · front = önden, çekmece önleriyle AYNI HİZADA
 *  (dikmenin kenarını da örter). */
type BayFillerPlace = 'between' | 'front';
/** O YANIN KAPAMASI: none = yalnız boşluk ·
 *  flat = düz kapama · L = düz kapama + dönüş. Her yan ayrı seçilir (yalnız boşluklu yanlarda). */
export type BayFillerShape = 'none' | 'flat' | 'L';
/** Sihirbazda girilen ÇEKMECE AYARI (kurulumda bütün çekmecelere uygulanır; sonradan çekmece panelinden tek tek değişir):
 *  ray · kasa · rayın altındaki boşluk (A) · kasa yüksekliği (boş = kasanın kendi / rayın sabit yüksekliği) · en uzun ray boyu (boş = en uzun). */
export interface BayDrawerPlan { railId: string | null; boxId: string | null; gap: number; boxHeight: number | null; maxLength: number | null }
export type BayFront = 'overlay' | 'inset';
export interface DrawerBayConfig {
  mode: BayMode; sides: BaySides;
  /** çekmece önleri gövdenin ön kenarından bu kadar GERİDE (menteşeli kapağın arkasında kalan pay) — İLAVE KABİNDE kabinin ÖNDEN boşluğu */ recess: number;
  /** SOL / SAĞ boşluk (önden bakışa göre): yan panel ↔ dikme / ilave kabin (menteşe payı) — iki yan ayrı girilir · ilave kabin arkadan bu
   *  kadar kısa (ARKADAN boşluk; dikmede okunmaz — dikme arkaya kadar gider) · panel kalınlığı (dikme / kapama / kabin; arayüzde değişmez) */
  gapL: number; gapR: number; backShort: number; thickness: number;
  filler: BayFillerPlace; /** SOL / SAĞ yanın kapaması (önden bakışa göre) */ fillerL: BayFillerShape; fillerR: BayFillerShape;
  /** kapama, çekmece önlerinin hizasından bu kadar geride (yalnız 'between') · L dönüşünün derinliği */ fillerRecess: number; fillerReturn: number;
  /** L'NİN YÖNÜ: dönüş parçası 'side' = dolabın yan paneline yaslı (dikmeden uzak yan) · 'upright' = DİKMEYE yaslı (çekmece dikmesine doğru). */
  fillerReturnAt: 'side' | 'upright';
  /** İLAVE KABİNİN KARKASI — hızlı gövdeyle aynı model: üst / alt yüz tam panel ya da kayıtlar (ön / arka · yatay / dikey · ölçü · çektirme),
   *  köşe birleşimleri (yan geçer / üst-alt geçer). */
  top: QuickBodyRails; bottom: QuickBodyRails; joins: Record<CornerKey, JoinPass>;
  /** İLAVE KABİN: hacmin üstünden / altından boşluk */ gapTop: number; gapBottom: number;
  /** çekmece adedi (üst üste) */ count: number;
  /** ÇEKMECE ÖNLERİ: 'overlay' = dikmelerin / ilave kabinin önüne basar (dikmeler önün kalınlığı kadar geride) ·
   *  'inset' = aralarına girer. Yeni bölme 'overlay'; alanı olmayan eski kayıt 'inset' kalır (Update yerleşmiş önleri değiştirmesin). */
  front: BayFront;
  /** çekmecelerin ayarı: dolu ise "Place" çekmeceleri de kurar (ray + kasa seçilmişse) */ drawer: BayDrawerPlan | null;
}
/** Başlangıç ayarı: 110° menteşede sektörde bırakılan pay ≈ 25 mm (ara parça); dikme 18 + 32 boşluk = 50 mm, önler 40 mm geride. */
export const BAY_DEFAULTS: DrawerBayConfig = {
  mode: 'upright', sides: 'left', recess: 40, gapL: 32, gapR: 32, backShort: 0, thickness: 18, filler: 'between', fillerL: 'flat', fillerR: 'flat', fillerRecess: 0, fillerReturn: 60, fillerReturnAt: 'side',
  top: { panel: true, front: { kind: 'none', size: 100, setback: 0 }, rear: { kind: 'none', size: 100, setback: 0 }, backRel: 'groove' },
  bottom: { panel: true, front: { kind: 'none', size: 100, setback: 0 }, rear: { kind: 'none', size: 100, setback: 0 }, backRel: 'groove' },
  joins: { tl: 'side', tr: 'side', bl: 'side', br: 'side' },
  gapTop: 0, gapBottom: 0, count: 3, drawer: null, front: 'overlay',
};
const BAY_LAST_KEY = 'yago.drawerBay.last';
/** Son kurulan bölmenin ayarı (tarayıcıda saklanır): yeni bölme bununla başlar. */
export function bayLast(): Partial<DrawerBayConfig> { try { return JSON.parse(localStorage.getItem(BAY_LAST_KEY) || '{}') as Partial<DrawerBayConfig>; } catch { return {}; } }
export function rememberBay(c: DrawerBayConfig): void { try { localStorage.setItem(BAY_LAST_KEY, JSON.stringify(c)); } catch { /* saklanamadı: önemsiz */ } }
/** Sihirbazın taslağı: seçilen hacim + ayar. `editOf` = yeniden düzenlenen bölmenin kapak grubu. */
export interface BayDraft { shapeId: string; pick: CavityPick; config: DrawerBayConfig; editOf?: string | null; /** sihirbazda çekmece ayarına (ray · kasa · A · B · boy) dokunuldu */ drawerTouched?: boolean }

/** Kapak tipi: left / right yan menteşe, up kalkar, down düşer, double iki kanat, fold katlanır, drawer çekmece önü, fixed menteşesiz. */
/** 'plain' = yönsüz kapak (açılış yönü işaretsiz) · 'empty' = boş bölme (kapak gibi bölünür, yerine hiçbir şey konmaz: üye VF / panel yok). */
export type DoorType = 'left' | 'right' | 'up' | 'down' | 'double' | 'fold' | 'drawer' | 'fixed' | 'plain' | 'empty';
/** Derz hizası: 'min'/'max' = levha o taraftaki kapağın arkasında; 'center' = derz levhanın ortasında. */
export type DoorAlign = 'min' | 'center' | 'max';
/** İki kanatlı hücre: kanat ölçüleri (toplam = hücre ölçüsü − kanat arası boşluk) + kanat arası boşluk (mm). */
export interface DoorLeafSplit { leaves: GapSpec[]; gap: number }

// ARKALIK — sınır = VF.backBound, üye = VF.backGroupId. 'outer' = çakma (arka yüze, bini kadar örter); 'inner' = kanallı (setback içerde).
// Kenar ilişkisi (grup başına): 'groove' panel tam boy, parça `inset` girer; 'nail' panel kısalır, parça `cover` örter.
// Tip / setback / inset / bini parça başına.
export type BackPlacement = 'outer' | 'inner';
/** Kenar ilişkisi (yalnız kanallı/iç parçada anlamlı): kanallı (panel tam boy) ya da çakma (panel arkalığın ön yüzünde biter). */
export type BackEdgeRel = 'groove' | 'nail';
/** Arkalık kenar referansı: bir sınır panelinin VF'si ya da gövde kutusunun kenarı. */
export interface BackBoundRef { vfId?: string; body?: boolean }
export interface BackBounds { uMin: BackBoundRef; uMax: BackBoundRef; vMin: BackBoundRef; vMax: BackBoundRef }
/** Arkalık düzlemindeki dikdörtgen (gövde-yerel u/v) + arkalığın ÖN (hacme bakan) yüzünün düzlem koordinatı. */
export interface BackRect { u0: number; u1: number; v0: number; v1: number; front: number }
export interface BackEdgeGaps { uMin: number; uMax: number; vMin: number; vMax: number }
/** Derz hizası: 'min'/'max' = levha o taraftaki parçanın arkasında; 'center' = derz levhanın ortasında. */
export type BackAlign = 'min' | 'center' | 'max';
/** Derz bağı (parça levhayı izler): bağlı levhanın VF id'si + derzin levhaya göre konumu. */
/** rel (yoksa 'groove'): groove → iki yandan kanal; nail → levha arkalığın önüne kadar kısalır, parçalar `jointIn` örter. */
export interface BackJointRef { vfId: string; align: BackAlign; rel?: BackEdgeRel }
/** Arkalık ağacı: leaf = parça; split kapak ağacıyla aynı kural. Alan = iç dikdörtgen; parça kendi tip / setback / giriş değerini taşır. */
export type BackNode =
  | {
    id: string; kind: 'leaf';
    placement?: BackPlacement; setback?: number;
    /** Kanallı: kenar başına kanala giriş (mm ≥ 0). Yalnız grup dikdörtgeninin o kenarına değen parçada anlamlı. */
    inset?: Partial<BackEdgeGaps>;
    /** Çakma: kenar başına sınır panelinin ÜZERİNE BİNME (mm; 0 = iç yüzünde biter, kalınlık/yok = tamamen örter). */
    cover?: Partial<BackEdgeGaps>;
    /** İç levhaya binme (mm, 0..levha kalınlığı); yoksa kalınlık / 2. İki yandaki parçalar ayrı değer taşır. */
    jointIn?: Partial<BackEdgeGaps>;
  }
  | {
    id: string; kind: 'split'; axis: 'u' | 'v'; sizes: GapSpec[]; gaps: number[]; children: BackNode[];
    /** SPACING: hedef parça ölçüsü (mm); parça sayısı her çözümde alandan türetilir. Sayı elle girilince kalkar. */
    targetSize?: number;
    /** DERZ BAĞI: k. derz her çözümde bağlı dikme/rafın güncel konumundan türetilir; bağlı ölçüler çözümden yazılır. */
    refs?: Record<number, BackJointRef>;
  };
/** Arkalık adayı: gövdenin ARKA yüzü düzleminde sınır paneli kenarlarından kurulan iç/dış dikdörtgen; alan büyükten küçüğe. */
export interface BackPick {
  /** Seçildiği arka yüzün köşe kutusu (gövde-yerel); gövde kenarları bununla sınırlanır. */
  faceBox?: CavityBox;
  key: string; axis: 0 | 1 | 2; side: 1 | -1; bounds: BackBounds;
  inner: BackRect; outer: BackRect; area: number;
  depth: BackBoundRef;
  boundPanelCount: number;
  /** Tıklanan nokta (u,v): açılı sınır panelinde arkalığın hangi tarafta kalacağını belirler. */
  at?: [number, number];
  /** EĞİMLİ arka yüz adayı: yüzün kendi düzleminde çözülmüş bölge (grup kurulmaz — VF.slopedBack paneli yerleşir). */
  sloped?: VirtualFace;
}
export interface BackGroup {
  id: string; shapeId: string;
  /** Bu levhayı KESEN, kenar sınırı olmayan açılı panellerin VF'leri. Yazılmamışsa sahnedeki açılı sınır panellerinin hepsi (levha onların arasına
   *  yerleştirilmiştir); bir panel SONRADAN döndürülürken o anki küme dondurulur (Geometry.freezeCutters) — önünden geçtiği dikme döndü diye kapak yarılmaz. */
  cutBy?: string[];
  axis: 0 | 1 | 2; side: 1 | -1;
  /** Parça varsayılanları (parça kendi değerini taşıyabilir): tip, kanallı setback (mm), kanala giriş (mm). */
  placement: BackPlacement;
  setback?: number;
  inset: number;
  bounds: BackBounds;
  /** KENAR İLİŞKİSİ (sınır paneliyle derz; iç parçalarda): yoksa 'groove'. 'nail' kenarın paneli arkalığın ön yüzüne kadar kısaltılır. */
  edgeRel?: Partial<Record<keyof BackBounds, BackEdgeRel>>;
  /** KANAL BOLLAŞTIRMA (mm, grup başına): kanal = parça kalınlığı + front (öne) + back (arkaya); derinlik = giriş + depth. Yoksa varsayılan. */
  grooveClear?: { front?: number; back?: number; depth?: number };
  /** KENAR BAŞINA bollaştırma (sınır / derz panelinin VF id'si → yalnız girilen alanlar); girilmeyen alan grup değerini izler. */
  grooveClearBy?: Record<string, { front?: number; back?: number; depth?: number }>;
  /** Derinlik referansı: sınır panelinin arka yüzü. Yoksa en gerideki sınır panelinin yüzü. Çakma (kısaltılan) kenar derinlik vermez. */
  depthRef?: BackBoundRef;
  /** Canlı derinlik referansı: düzlem `depthRef` panelinin arka yüzünden ölçülür → panel kısalınca / taşınınca arkalık izler. */
  depthRefLive?: boolean;
  /** İÇ dikdörtgen (sınır panellerinin iç yüzleri / gövde kenarları); front = sınır panellerinin ARKA yüzü (P). */
  rect: BackRect;
  /** Bölme ağacı (kök = iç dikdörtgen). */
  tree: BackNode;
  /** Parçalar arası varsayılan boşluk (mm). */
  gap: number;
  /** ÇIPA (u,v): dönmüş sınır panelinde alan çıpanın tarafına kırpılır. Yoksa merkez. */
  anchor?: [number, number];
  thickness: number;
  /** Üye VF id'leri: ağacın DFS yaprak sırası. Üye i ↔ VF.backIndex = i. */
  memberVfIds: string[];
  name?: string;
  createdAt: number;
  /** Hızlı gövdenin kurduğu arkalık: ayarlar yeniden uygulanınca bu grup yerinde güncellenir. */
  quickBody?: boolean;
  /** KERTİK YÜZÜNDEKİ arkalık ("panel yerine arkalık" — NotchService): anahtar = engel kimliği : boşluk yüzü. */
  notchKey?: string;
  /** ÇEKMECE TABANI: kasanın alt yüzündeki (−Y) "arkalık" — çakma / kanallı, kanal başlangıcı (setback), kanala giriş ve kanal payı arkalıkla
   *  aynı alanlar. Rolü "Drawer bottom"; kasa ayarı değişince yerinde güncellenir (DrawerService). */
  drawerBottom?: boolean;
  /** Seçildiği ARKA yüzün köşe kutusu (gövde-yerel; L gövdede çentikli yüz kutudan dar): gövde kenarı sınırları bu kutuyu okur. */
  faceBox?: CavityBox;
  /** ASKI APARATI (HardwareService): bu arkalığın köşelerine — yan panel ile arkalık arasına — yerleşen askı aparatları. Yoksa dolap asılmaz. */
  hanger?: BackHangerSpec;
}

/** Raf/dikme boşluğu: değer (mm) + kilit (küp boyutlanınca sabit kalır). */
export interface GapSpec { value: number; locked: boolean; edited?: boolean }
export interface CavityBox { min: [number, number, number]; max: [number, number, number] }
/** Hacim adımı: grup hacminin bir yüzü extrude modlarıyla (fixed / dyn / ref) itilir; her rebuild'de sırayla uygulanır. */
export interface CavityStep {
  id: string; faceNormal: Vec3; axisLabel: string; value: number; isFixed: boolean; timestamp: number;
  /** Tıklama, gövde kutusuna oransal — şekilli hacimde hangi bağlantılı yüzün hareket edeceğini seçer. */
  anchorFrac?: Vec3;
  refShapeId?: string; refFaceGroupIndex?: number; refNormalWorld?: Vec3; refPointWorld?: Vec3;
  resolvedValue?: number;
}
/** Hacim adayı: tohumdan taşarak bulunan serbest bölge. bbox = açıklık, boxes = hücreler, surface = önizleme, seed = çıpa. */
export interface CavityPick {
  key: string; bbox: CavityBox; boxes: CavityBox[]; surface: number[]; seed: [number, number, number];
  /** 'shaped' = bağlantılı serbest bölgenin tamamı; 'box' = tohumu içeren maksimal kutu. */
  shape: 'shaped' | 'box';
  /** arrow = tıklanan yüzden içeri; axis = dizilim ekseni (raf Y, dikme okun yatay diki); facing = sayım tarafı; at = giriş noktası. */
  axis: 0 | 1 | 2; facing: 1 | -1; at: [number, number, number];
  arrow: { axis: 0 | 1 | 2; facing: 1 | -1 };
  /** "Biçimi izleyen" seçenek: hacim aynı, üyeler komşu panellerin çizimle açılan boşluklarına uzar (`ids` = o paneller, `boxes` = boşlukların
   *  bu hacme değen kısmı — yalnız önizleme için). */
  fit?: { ids: string[]; boxes: CavityBox[] };
}
/** RAF / DİKME GRUBU: n panel + n+1 boşluk; hacim her rebuild'de çıpa etrafında yeniden büyütülür, boşluklar kilit kuralıyla dağıtılır. */
export interface PanelGroup {
  id: string; shapeId: string;
  kind: 'shelf' | 'divider';
  /** Dizilim ekseni: raf = 1 (Y); dikme oka paralel (ok Z → 0, ok X → 2). */
  axis: 0 | 1 | 2;
  arrow?: { axis: 0 | 1 | 2; facing: 1 | -1 };
  /** Üye VF normali = facing·eksen; boşluk/üye sayımı tıklanan taraftan (facing<0 → MAX). Yoksa +1. */
  facing?: 1 | -1;
  /** Hacim çıpası: gövde yerel kutusundaki oran (resize'da aynı boşluğa düşer). */
  anchorFrac: [number, number, number];
  cavity: CavityBox;
  region?: CavityBox[];
  /** Düz kutu alternatifi: kayıtlı kutuya (gövde oranı) en çok örtüşen maksimal kutu. */
  boxMode?: boolean;
  boxFrac?: CavityBox;
  /** Üyeler "yüzeyin şeklini al" ile doğar (VF.fitFaceShape): komşu panellerin çizimle açılan boşluklarına uzarlar. */
  fitShape?: boolean;
  count: number;
  gaps: GapSpec[];
  /** HEDEF ARALIK (>0): adet her çözümde açıklıktan türetilir (eşit boşluk hedefe en yakın). Adet/boşluk elle girilince kalkar. */
  targetGap?: number;
  thickness: number;
  /** Üye başına kalınlık; eksik/kısa ise `thickness`. */
  memberThicknesses?: number[];
  cavitySteps?: CavityStep[];
  /** Kapak derzine bağ (levha kapağı izler; tersi DoorNode.refs): `member` derze göre konumlanır; kapak / derz silinirse bağ düşer. */
  doorBond?: DoorBond;
  memberVfIds: string[];
  /** Grup adı (vars. 'Shelf' / 'Divider'); üye panellerin adı budur. */
  name?: string;
  /** Üyelerin panel tipi (raf: sabit / hareketli); yoksa yüzey varsayılanı. Üye VF.panelType bunu ezer. */
  panelType?: PanelTypeId;
  /** Üyelerin bağlayıcı seti (grup başına; bkz. VirtualFace.connectorSets). */
  connectorSets?: Partial<Record<ConnectorGroup, string | null>>;
  /** Üyelerin delik yüzü (bkz. VirtualFace.connectorFlip). */
  connectorFlip?: boolean;
  /** HAREKETLİ RAF: yan paneldeki pim deliği sırası (yalnız tipi hareketli raf olan grupta; yoksa sıra yok — yalnız rafın kendi pim deliği). */
  pinRow?: PinRow;
  /** HAREKETLİ RAF: önden / yanlardan kısalma (yerleştirirken girilir; yoksa rolün varsayılanı — bkz. PanelTypeRule.clearance). */
  clearance?: ShelfClearance;
  createdAt: number;
}
/** HAREKETLİ RAF PİM SIRASI: rafın pim deliğinin üstüne / altına ek delikler.
 *  'count' = her rafın kendi deliğinden yukarı `up`, aşağı `down` delik, `pitch` aralıkla ·
 *  'span' = hacmin altından `bottom`, üstünden `top` pay bırakılıp arası `pitch` aralıkla delinir; raflar YALNIZ bu deliklere oturur. */
export interface PinRow { mode: 'count' | 'span'; up: number; down: number; pitch: number; top: number; bottom: number }
export const DEFAULT_PIN_ROW: PinRow = { mode: 'count', up: 2, down: 2, pitch: 32, top: 64, bottom: 64 };

/* ───────── HIZLI GÖVDE (PanelGroupService › hızlı gövde) ───────── */
/** Taban tipi: düz (yere oturur) / ayaklı (paneller ayak kadar yukarıda) / bazalı (yanlar yere iner, alt panel baza kadar yukarıda). */
type FaceExtrudeValueMode = 'fixed' | 'dyn' | 'ref';
export type QuickBodyBase = 'plain' | 'legs' | 'plinth';
/** Hızlı gövde parçaları (VF.quickBody); aynı rolde birden çok yüz → `key#n`. topFront / … = üst / alt panel yerine kayıtlar. */
export type QuickBodyPartBase = 'top' | 'left' | 'right' | 'bottom' | 'plinth' | 'rearPlinth' | 'topFront' | 'topRear' | 'bottomFront' | 'bottomRear' | 'cornerPost';
/* ───────── KÖŞE DOLABI (iki ARKA duvarı olan gövde) ─────────
   İki arka duvarın birleştiği dış köşede, içeride, arkalıkların ÖNÜNDE dik kayıt(lar) = köşe dikmesi; alt ↔ üst panel arasında, genişlik `width`.
   Duvar 'a' = büyük arka yüz (ilk arkalık "Back"), 'b' = öteki ("Back 2"). `post`: yok · yalnız a duvarında · yalnız b duvarında · ikisi de
   ('ab' = a'daki geçer, b'deki onun önüne dayanır · 'ba' = tersi). Köşeden büyük duvarın arkalığı geçer (arkalık servisinin kuralı). */
export type CornerPostKind = 'none' | 'a' | 'b' | 'ab' | 'ba';
interface QuickCorner { post: CornerPostKind; width: number }
const DEFAULT_CORNER: QuickCorner = { post: 'none', width: 100 };
export const cornerOf = (cfg: Pick<QuickBodyConfig, 'corner'>): QuickCorner => ({ ...DEFAULT_CORNER, ...(cfg.corner ?? {}) });
export type QuickBodyPart = QuickBodyPartBase | `${QuickBodyPartBase}#${number}`;
/* ───────── KAYITLAR ─────────
   Üst / alt panel yerine kısa paneller. `kind`: 'horizontal' (yatay şerit) · 'vertical' (ön / arka yüzde dik) · 'none'.
   `setback` = ön / arka yüzden içeri çekme (mm); kalınlık = gövde panel kalınlığı. */
export type RailKind = 'none' | 'horizontal' | 'vertical';
/** Arka kayıt ↔ kanallı arkalık: 'groove' = arkalık kayda kanal açar · 'infront' = kayıt arkalığın önünde. Çakma arkalıkta anlamsız. */
export type RailBackRel = 'groove' | 'infront';
/** Dikey kayıt ↔ aynı yüzdeki tam panel: 'panel' = panel geçer (varsayılan) · 'rail' = kayıt geçer, panel kısalır. */
type RailJoin = 'panel' | 'rail';
export interface RailSpec { kind: RailKind; size: number; setback: number; join?: RailJoin }
/** Üst ya da alt yüzün yapısı: tam panel ya da kayıtlar (ön + arka; ikisi de 'none' → açık). */
/** Üst / alt yüz yapısı: tam panel ve ön / arka kayıtlar bağımsız; panel varken kayıtlar ona dayanır / istiflenir.
 *  `mode` = eski alan, `railsOf` çevirir. */
export interface QuickBodyRails { panel: boolean; front: RailSpec; rear: RailSpec; backRel: RailBackRel; mode?: 'panel' | 'rails' }
export const DEFAULT_RAILS: QuickBodyRails = {
  panel: true, front: { kind: 'none', size: 100, setback: 0 }, rear: { kind: 'none', size: 100, setback: 0 }, backRel: 'groove',
};
/** Etkin kayıt ayarı (alan yok → tam panel; eski `mode` kaydı → `panel`, eski tam panelde kayıtlar yok). */
export const railsOf = (cfg: Pick<QuickBodyConfig, 'top' | 'bottom'>, face: 'top' | 'bottom'): QuickBodyRails => {
  const r = cfg[face];
  if (!r) return DEFAULT_RAILS;
  const legacy = typeof r.panel !== 'boolean';
  const panel = legacy ? r.mode !== 'rails' : r.panel;
  const front = { ...DEFAULT_RAILS.front, ...(r.front ?? {}) }, rear = { ...DEFAULT_RAILS.rear, ...(r.rear ?? {}) };
  if (legacy && panel) { front.kind = 'none'; rear.kind = 'none'; }
  return { panel, front, rear, backRel: r.backRel ?? 'groove' };
};
/** Köşe birleşimi: 'side' = yan panel köşeden geçer (üst/alt arada), 'horiz' = üst/alt panel geçer (yan arada). */
export type JoinPass = 'side' | 'horiz';
export type CornerKey = 'tl' | 'tr' | 'bl' | 'br';
/** GÖVDE AYAKLARI (gövde `parameters.legs`): silindir ayak; yükseklik alt panelin alt yüzünden canlı okunur (`bottomVfId`), bulunamazsa `height`. */
export interface BodyLegs {
  count: 4 | 5 | 6; diameter: number; side: number; front: number; rear: number; height: number; bottomVfId?: string;
  /** 5 ayakta 5. ayak: 'centre' (varsayılan) ya da 'front' = ön kenarın ortası */ fifth?: LegFifth;
}
export interface QuickBodyConfig {
  base: QuickBodyBase;
  thickness: number;
  joins: Record<CornerKey, JoinPass>;
  /** Baza: yükseklik, ön bazanın önden geri çekilmesi, arka bazanın arkadan öne alınması, arka baza var mı. */
  plinth: { height: number; front: number; rear: number; rearPlinth: boolean };
  /** Ayaklar: bazalıda isteğe bağlı (count 0 = yok); ayaklı tabanda zorunlu. */
  legs: {
    count: 0 | 4 | 5 | 6; height: number; diameter: number; side: number; front: number; rear: number;
    /** 5 ayakta 5. ayak: 'centre' (varsayılan) ya da 'front' = ön kenarın ortası */ fifth?: LegFifth;
    /** Ayak seti (Aksesuar sekmesi; seçilmemişse kütüphanedeki ilk set) — model + Ø her zaman setten (PanelGroupService.quickLegsOf). */
    presetId?: string | null; legModelId?: string | null;
    /** Düzen / mesafeler elle girildi: adet / mesafeler buradaki değerler; yoksa setten canlı (eski kayıtta `custom` aynı anlamda). */
    ownLayout?: boolean; custom?: boolean;
    /** Eski kayıt: ayak ayak kurallar (yerleşimde okunmaz). */
    rules?: LegRule[] | null;
  };
  back: {
    enabled: boolean; placement: BackPlacement; thickness: number; setback: number; inset: number;
    clear: { front: number; back: number; depth: number };
    /** ÇAKMA arkalık: dolabın yanlarının DIŞ yüzünden bırakılan boşluk (mm, iki yanda aynı); yoksa 0 = yanları tam örter. */ sideGap?: number;
  };
  /** Üst / alt yüz: tam panel ya da kayıtlar (yoksa tam panel — eski kayıtlar). */
  top?: QuickBodyRails;
  bottom?: QuickBodyRails;
  /** Panel uç uzatma / kısaltma (mm; + uzatır): parçanın VF'sine uç kuralı olarak yazılır (VirtualFace.quickEdges) — adım değil. */
  ext?: Partial<Record<QuickBodyPanelKey, PanelEdgeExt>>;
  /** Arkalık referansı: setback bu parçanın arka yüzünden ölçülür (parça kısalınca arkalık izler). null → kanallı arka kayıt, o da yoksa
   *  gövdenin arka yüzü; 'body' → her zaman gövdenin arka yüzü. */
  backRef?: QuickBackRefKey | 'body' | null;
  /** Köşe dolabı: arka köşe dikmeleri + köşeden geçen arkalık (yalnız iki arka duvarlı gövdede okunur; yoksa dikme yok). */
  corner?: QuickCorner;
  /** GÖVDENİN BAĞLAYICISI (grup başına set kimliği · null = yok): gövdedeki bütün paneller — sonradan atılan raf / dikme / panel dahil — kendi
   *  seçimi yoksa bunu kullanır; yoksa grubun varsayılan seti (ConnectorService.panelSetPick). Yerleşmiş gövdede `parameters.quickBody` içinde. */
  connectorSets?: Partial<Record<ConnectorGroup, string | null>>;
}
export type QuickBackRefKey = QuickBodyPanelKey | 'topRear' | 'bottomRear';
export type QuickBodyPanelKey = 'left' | 'right' | 'top' | 'bottom';
export type PanelEdgeDir = 'front' | 'rear' | 'top' | 'bottom' | 'left' | 'right';
type PanelEdgeExt = Partial<Record<PanelEdgeDir, number>>;
/** Panelin düzenlenebilen uçları: yanlarda ön / arka / üst / alt, üst / alt panelde ön / arka / sol / sağ. */
export const PANEL_EDGE_DIRS: Record<QuickBodyPanelKey, PanelEdgeDir[]> = {
  left: ['front', 'rear', 'top', 'bottom'], right: ['front', 'rear', 'top', 'bottom'],
  top: ['front', 'rear', 'left', 'right'], bottom: ['front', 'rear', 'left', 'right'],
};
/** Panelin uç değeri (yoksa 0). */
export const panelEdgeOf = (cfg: QuickBodyConfig, key: QuickBodyPanelKey, dir: PanelEdgeDir): number => cfg.ext?.[key]?.[dir] ?? 0;
/* ───────── AKSESUAR KÜTÜPHANESİ (AccessoryService) ───────── */
export type AccessoryUnit = 'mm' | 'cm' | 'm' | 'in';
/** 'panelTypes' = Panel rules: kenar bandı + bağlayıcı kuralları tek ekranda (eski ayrı 'edgeBands' ekranı bununla birleşti). */
type AccessoryCategory = 'legs' | 'legLayouts' | 'rails' | 'hinges' | 'hingeSets' | 'lifts' | 'hangers' | 'layers' | 'connectors' | 'layouts' | 'panelTypes' | 'drawerBoxes';
/** Aksesuar katmanı: kütüphane geneli liste; parça `layerId` ile bağlanır, katman rengi parçayı boyar. */
export interface AccessoryLayer { id: string; name: string; color: string; createdAt: number }
/** Delik (genel): aksesuar çerçevesinde silindir. `dir` delme yönü, `pos` ağız merkezi, `diameter` / `depth` mm.
 *  `part` verilirse `pos` o parçanın ölçeksiz model uzayında (parça uzayınca delik yerini korur). Panele etkisi: silindir ∩ panel çıkarılır. */
export interface HoleSpec { id: string; part?: LegPartRole | null; pos: Vec3; dir: Vec3; diameter: number; depth: number; name?: string }
/** Paneldeki delik kaydı (üretim / CNC; her rebuild'de): giriş noktası, yön, çap, gerçek derinlik, giriş yüzü, geçiyor mu, kaynak. */
export interface PanelHole {
  id: string; entry: Vec3; dir: Vec3; diameter: number; depth: number; through: boolean; face: AxisDir | null;
  source: { kind: 'leg'; setId: string; legIndex: number; holeId: string } | { kind: string; [k: string]: unknown };
}
/** Ayak parçası rolü: taban (zemine basar) · gövde/mil (set yüksekliğine göre UZAR) · üst tabla (panele vidalanır). */
export type LegPartRole = 'base' | 'stem' | 'top';
/** İçe aktarılmış model (baytlar IndexedDB'de). `size` normalize ölçü. DWG / DXF'ten çevrilmişse baytlar STL; `source` / `note` dönüşüm bilgisi. */
export interface AccessoryModel {
  id: string; name: string; fileName: string; ext: string; unit: AccessoryUnit; upAxis: 'y' | 'z'; size: Vec3; createdAt: number;
  source?: string; note?: string;
}
/** Ayak parçası: `dims` nihai ölçü (mm), `offset` taşıma (y istif içinde, toplam boy değişmez), `stretch` ayak boyuyla uzar
 *  (yoksa yalnız orta parça). `scale` eski kayıt. */
export interface LegModelPart {
  modelId: string; role: LegPartRole; offset?: Vec3; dims?: Vec3; stretch?: boolean; scale?: [number, number]; layerId?: string | null;
  /** Panele giren kısım (mm): parçanın tepesinden bu kadarı temas düzleminin üstünde (pimler); yalnız en üst parçada okunur. */
  embed?: number;
}
/* ───────── AYAKLAR (Accessories › Legs — çekirdek: AccessoryService › AYAKLAR) ─────────
   AYAK = donanımın kendisi + PANELE açılan delikler. İki tip:
     'rep'   = TEMSİLİ ayak (hazır resim: taban · boru · kovan · tabla) — yalnız ölçüler ve delikler girilir;
     'model' = KENDİ MODELİ (DWG / STL; 3 yuva: Top · Middle · Bottom) — delikler yine panelin üstünde girilir.
   DİZİLİM (kaç ayak, yandan / önden / arkadan mesafe) ayağa ait DEĞİLDİR: ayrı kütüphane kaydıdır (LegPreset = Accessories › Leg layout);
   aynı ayak başka dizilimlerle, aynı dizilim başka ayaklarla kullanılır. */
export type LegKind = 'rep' | 'model';
export type LegPlate = 'square' | 'round';
/** PANELDEKİ AYAK DELİĞİ: ayak ekseninden `x` SAĞA, `z` ÖNE (mm; dolabın ön-sol ayağı için girilir) · Ø · derinlik (0 = panel boyunca). */
export interface LegHole { id: string; x: number; z: number; d: number; depth: number }
/** Temsili ayağın ölçüleri (mm): tabla (panele dayanan parça; `plate` kare / yuvarlak, yuvarlakta `plateW` = Ø) · kovan · boru · taban. */
export interface LegRep { plate: LegPlate; plateW: number; plateD: number; plateT: number; collarD: number; collarH: number; tubeD: number; footD: number; footH: number }
/** Ayak kaydı. `parts` = kendi modelinin yuvaları (temsili ayakta boş). `holes` ESKİ kayıt (delik modelin üstünde) — açılışta `panelHoles`a çevrilir.
 *  `mirror`: delikler ve model köşeye göre aynalanır (sağdaki ayaklarda x, arkadakilerde z ters) — köşeye bakan tablalı ayaklar için.
 *  `h` = anma yüksekliği (ayaklı gövde / serbest set bununla gelir), `hMin`–`hMax` = ayar aralığı (bilgi + uyarı). Yıldızlı ayak kendiliğinden gelir. */
export interface LegModel {
  id: string; name: string; parts: LegModelPart[]; holes?: HoleSpec[]; stretch?: LegPartRole; createdAt: number;
  kind?: LegKind; rep?: LegRep; panelHoles?: LegHole[]; mirror?: boolean; h?: number; hMin?: number; hMax?: number;
  brand?: string; code?: string; note?: string; isDefault?: boolean; updatedAt?: number;
}
/** AYAK DİZİLİMİ (Accessories › Leg layout; eski adı "ayak seti"): kaç ayak + kenarlardan mesafeler. `legModelId` / `height` ESKİ alanlar
 *  (set = model + düzen iken) — okunmaz; ayak ayrıca seçilir. Yıldızlı dizilim kendiliğinden gelir. */
export interface LegPreset {
  id: string; name: string; legModelId: string | null; count: 4 | 5 | 6; side: number; front: number; rear: number; height: number; createdAt: number;
  /** 5 ayakta 5. ayak: 'centre' (varsayılan) ya da 'front' = ön kenarın ortası (önden mesafeyle) */ fifth?: LegFifth;
  rules?: LegRule[];
  isDefault?: boolean;
}

/* ───────── PANEL TİPLERİ + BAĞLAYICILAR (ConnectorService) ─────────
   Panel tipi = panelin dolaptaki görevi. Tip başına kenar kuralları (hangi kenara hangi bağlayıcı, nasıl dizilir) ve yüzey başına
   izinli tipler + varsayılan kütüphanede saklanır; ileride kenar bandı da aynı tip / kenar rolünü kullanır. */
export type BasePanelTypeId =
  | 'leftSide' | 'rightSide' | 'top' | 'bottom' | 'rearPanel' | 'back' | 'divider' | 'fixedShelf' | 'adjustableShelf'
  | 'topFrontRailH' | 'topFrontRailV' | 'topRearRailH' | 'topRearRailV'
  | 'bottomFrontRailH' | 'bottomFrontRailV' | 'bottomRearRailH' | 'bottomRearRailV'
  | 'frontPlinth' | 'rearPlinth' | 'columnSide' | 'columnFront' | 'beamFront' | 'beamHoriz'
  // köşe dolapları: kör kapak · ekstra parça (kör kapağın yanındaki dolgu) · iç ekstra parça · arka köşe dikmesi (iki arkalığın birleştiği kayıt)
  | 'blindDoor' | 'filler' | 'fillerInner' | 'cornerPost'
  // çekmece kasası: sol / sağ yan · ön · arka · taban (Accessories › Drawer box; kuralları Panel rules › Drawer box sayfasında)
  | 'drawerLeft' | 'drawerRight' | 'drawerFront' | 'drawerBack' | 'drawerBottom' | 'drawerDoor'
  // iç çekmece bölmesi (hacimden çekmece): dikme · kapama · kapama dönüşü · ilave kabinin yanı / üstü / altı (Panel rules › Inner drawers)
  | 'bayUpright' | 'bayFiller' | 'bayFillerReturn' | 'bayCabSide' | 'bayCabTop' | 'bayCabBottom' | 'bayCabRailH' | 'bayCabRailV' | 'free';
/** Panel tipi: yerleşik tip ya da onun KOPYASI (`<taban>~<kimlik>` — Accessories › Panel rules'ta "Duplicate"). Kopya tabanının yerine geçer
 *  (aynı düzlem, aynı yüzeylerde sunulur), kendi adı ve kendi kenar kuralları (bağlayıcı + bant) vardır: "Fixed shelf 2 — arkada bağlayıcı yok". */
export type PanelTypeId = BasePanelTypeId | `${BasePanelTypeId}~${string}`;
export interface PanelTypeCopy { id: PanelTypeId; base: BasePanelTypeId; name: string }
/** Panelin yerleştiği yüzey: gövde yüzü rolü, yüzün özel görevi (kolon / kiriş — Geometry.FaceKind) ya da iç panel aracı (raf / dikme / arkalık). */
export type PanelSurface = PanelEdgeDir | 'shelf' | 'divider' | 'back' | 'columnSide' | 'columnFront' | 'beamFront' | 'beamHoriz';
/* BAĞLAYICI SETİ (Accessories › Layout) — bağlayıcıdan ve panel tipinden BAĞIMSIZ kütüphane kaydı: birleşim boyunca hangi bağlayıcının nereye
   geleceği. Set bir GRUBA aittir (sabit · hareketli): panel tipinin kenarı yalnız GRUBU söyler (Accessories › Connector rules), hangi setin kullanılacağı
   PANELDE seçilir (o grubun setleri arasından; seçilmezse grubun varsayılan seti).
   Set = SATIRLAR; her satır = TEK bağlayıcı + kendi ölçüleri (dört kuraldan biri) + geçerli olduğu birleşim boyu aralığı. Aynı `rule`
   kimliğini taşıyan satırlar arayüzde TEK KURALDIR: boy aralığını paylaşır, her bağlayıcı kendi ölçü bloğuyla durur. Bir boya denk gelen
   satırların HEPSİ uygulanır.
   Kurallar — `start` her zaman baştan (önden) TAM mesafe:
   'ends'  = baştan `start` + sondan `end`; boy `midFrom`'a ulaşınca tam ortaya bir tane daha ·
   'grid'  = 32 ızgarası: sonda `end` EN AZ mesafedir, delik ızgarada ona en yakın deliğe oturur (kalan pay sonda kalır); boy `midFrom`'a
             ulaşınca ortaya en yakın ızgara deliğine bir tane daha ·
   'steps' = verilen adımlarla sırayla ilerler (1. adım, 2. adım …), sonda `end` yine EN AZ mesafe ·
   'list'  = doğrudan liste: her nokta baştan ya da sondan verilen mesafede. */
export type ConnectorGroup = 'fixed' | 'movable';
export type LayoutKind = 'ends' | 'grid' | 'steps' | 'list';
/** 'steps' adımı: `d` mm ilerleyip delik koyar, `n` kez (0 = sığdığı kadar). (`c`: ESKİ, bkz. LayoutLine.connector2Id.) */
interface LayoutStep { d: number; n: number; c?: number }
/** 'list' noktası: baştan ya da sondan `d` mm · 'mid' = birleşimin TAM ORTASINDAN `d` mm (0 = tam orta, eksi = öne, artı = arkaya). */
/** Liste noktası: `from` ucundan (ya da ortadan) `d` mm. `frac` (yalnız ön / arka): ölçü o uçtan boyun KESRİNDEN başlar — ön: L·frac + d ·
 *  arka: L − (L·frac + d). Başka yazılımların dizilim dosyalarındaki "L/4 + 64", "L − (L/3)" böyle yazılır (orta = L/2 + d). */
export interface LayoutPoint { from: 'start' | 'end' | 'mid'; d: number; frac?: number; c?: number }
export type StepEnds = 'front' | 'both' | 'centre';
export interface LayoutLine {
  id: string; connectorId: string | null; kind: LayoutKind;
  /** Kural kimliği: aynı kuralın bağlayıcı satırları bunu paylaşır (boy aralıkları da aynıdır); yoksa satır tek başına bir kuraldır. */
  rule?: string;
  /** Geçerli olduğu birleşim boyu (mm, ikisi de dahil; boy tam mm'ye yuvarlanarak bakılır). `max` 0 = üst sınır yok. */
  min: number; max: number;
  start: number; end: number; midFrom: number; pitch: number; steps: LayoutStep[]; points: LayoutPoint[];
  /** 'steps' uçları: 'front' (varsayılan) = ön SABİT `start`, arka EN AZ `end` · 'both' = ön + arka SABİT · 'centre' = ön ve arka EŞİT, en az
   *  `start` — adım deseni ortalanır (delikler arası adımlar bozulmaz). */
  stepEnds?: StepEnds;
  /** 'list' kipi: 'hand' (varsayılan) = `points` elle · 'equal' = önden `start` + arkadan `end` SABİT, `count` bağlayıcı (uçlar dahil) arası EŞİT
   *  (`points` saklanır, elle kipe dönülünce geri gelir). */
  /** 'gap' = uçlar yine SABİT, adet OTOMATİK: aralık `gap`'e (yaklaşık) en yakın çıkacak kadar bağlayıcı, aralar eşit. */
  listMode?: 'hand' | 'equal' | 'gap'; count?: number; gap?: number;
  /** ESKİ KAYIT: `true` = 'both'. Okurken `stepEndsOf` çevirir; arayüz seçince silinir. */
  endFixed?: boolean;
  /** ESKİ KAYIT: satırda 2. bağlayıcı + nokta başına seçim. Açılışta ayrı satırlara çevrilir (ConnectorService.migrateConnectorGroups). */
  connector2Id?: string | null; use?: { start?: number; mid?: number; end?: number };
}
export interface ConnectorLayoutSet {
  id: string; name: string; lines: LayoutLine[]; createdAt: number;
  /** Kullanıcı düzenleyicide kaydetti (hazır katalog seti artık katalogla tazelenmez). */
  updatedAt?: number;
  /** Grubu (yoksa 'fixed') · grubunun VARSAYILAN seti mi (grupta işaretli yoksa ilk set varsayılandır). */
  group?: ConnectorGroup; isDefault?: boolean;
}
/** Kenar kuralı: o kenara atılacak bağlayıcı GRUBU + DELİK YÜZÜ: `flipFace` → B yüzündeki işlemler (ör. kam yuvası) panelin öteki geniş yüzüne
 *  (varsayılan: görünmeyen yüz — bkz. ConnectorService.hiddenFaceRole / holeFaceOptions). Panel bunu kendi kaydıyla ezebilir (connectorFlip). `layoutId`: ESKİ KAYIT (kenara atanmış dizilim) — açılışta gruba çevrilir. */
export interface EdgeConnectorRule { group?: ConnectorGroup; flipFace?: boolean; layoutId?: string }
/** ESKİ kayıt (6. tura kadar): dizilim bağlayıcının / kenar kuralının içindeydi. Yalnız açılışta yeni dizilimlere çevrilirken okunur
 *  (ConnectorService.migrateLegacyLayouts). */
export interface LegacyLayout {
  mode?: 'ends' | 'step' | 'spacing' | 'count'; start?: number; end?: number; midFrom?: number; pitch?: number; fill?: 'steps' | 'middle';
  steps?: Array<{ k: number; n: number }>; ranges?: Array<LegacyLayout & { upTo: number }>;
}
export interface LegacyEdgeRule extends LegacyLayout { connectorId: string | null; custom?: boolean; flipFace?: boolean }
/** Tip kuralı: kenar rolü (ön / arka / üst / alt / sol / sağ) → o kenar başka panele dayanıyorsa atılacak bağlayıcı grubu. */
export interface PanelTypeRule {
  edges: Partial<Record<PanelEdgeDir, EdgeConnectorRule[]>>;
  /** ÇENTİK kenarları (panelin kutusundan içeride kalan kenar: kolon / kiriş çentiği) — kenar rolü başına AYRI kural. Kayıt yoksa çentik
   *  kenarı o roldeki ana kenarın kuralını izler; grupsuz kayıt = çentikte bağlayıcı YOK. */
  notch?: Partial<Record<PanelEdgeDir, NotchEdgeRule>>;
  /** HAREKETLİ RAF rolünün varsayılan boşlukları (Panel rules): yeni hareketli raflar önden / yanlardan bu kadar kısa gelir. */
  clearance?: ShelfClearance;
}
/** Raf boşluğu (mm): `front` = önden kısalma (raf ön yüzü gövde önünden bu kadar geride) · `side` = HER İKİ yandan kısalma (yan panelle arası). */
export interface ShelfClearance { front: number; side: number }
export const DEFAULT_SHELF_CLEARANCE: ShelfClearance = { front: 20, side: 1 };
export interface NotchEdgeRule { group?: ConnectorGroup; flipFace?: boolean }
export interface PanelSurfaceRule { allowed: PanelTypeId[]; def: PanelTypeId }
export interface PanelTypeConfig { rules: Partial<Record<PanelTypeId, PanelTypeRule>>; surfaces: Partial<Record<PanelSurface, PanelSurfaceRule>>; /** tip kopyaları (sıra = oluşturulma) */ copies?: PanelTypeCopy[] }
/** Kayıttan gelen ayar → güncel biçim (liste). Dizilimsiz ESKİ kurallar (bağlayıcı + gömülü dizilim) açılışta çevrilmek üzere korunur. */
export function normalizePanelTypeConfig(raw: { rules?: unknown; surfaces?: unknown; copies?: unknown } | null | undefined): PanelTypeConfig {
  const rules: PanelTypeConfig['rules'] = {};
  for (const [type, rule] of Object.entries((raw?.rules ?? {}) as Record<string, { edges?: Record<string, unknown> } | undefined>)) {
    const edges: PanelTypeRule['edges'] = {};
    for (const [edge, v] of Object.entries(rule?.edges ?? {})) {
      const list = (Array.isArray(v) ? v : v ? [v] : []).filter((r): r is EdgeConnectorRule => !!r && typeof r === 'object' && !!((r as EdgeConnectorRule).group || (r as EdgeConnectorRule).layoutId || (r as LegacyEdgeRule).connectorId));
      if (list.length) edges[edge as PanelEdgeDir] = list;
    }
    const notch: NonNullable<PanelTypeRule['notch']> = {};
    for (const [edge, v] of Object.entries((rule as { notch?: Record<string, NotchEdgeRule | null> } | undefined)?.notch ?? {})) {
      if (!v || typeof v !== 'object') continue;
      notch[edge as PanelEdgeDir] = v.group === 'fixed' || v.group === 'movable' ? { group: v.group, ...(v.flipFace ? { flipFace: true } : {}) } : {};
    }
    const cl = (rule as { clearance?: Partial<ShelfClearance> } | undefined)?.clearance;
    const clearance = cl && typeof cl === 'object' ? { front: Math.max(0, Number(cl.front) || 0), side: Math.max(0, Number(cl.side) || 0) } : undefined;
    rules[type as PanelTypeId] = { edges, ...(Object.keys(notch).length ? { notch } : {}), ...(clearance ? { clearance } : {}) };
  }
  const seen = new Set<string>();
  const copies = (Array.isArray(raw?.copies) ? raw.copies as Array<Partial<PanelTypeCopy> | null> : []).filter((c): c is PanelTypeCopy =>
    !!c && typeof c.id === 'string' && typeof c.base === 'string' && c.id.startsWith(`${c.base}~`) && !seen.has(c.id) && !!seen.add(c.id))
    .map(c => ({ id: c.id, base: c.base, name: String(c.name ?? '').trim() || 'Panel' }));
  return { rules, surfaces: (raw?.surfaces ?? {}) as PanelTypeConfig['surfaces'], ...(copies.length ? { copies } : {}) };
}
/* KENAR BANDI (ConnectorService › 8, arayüz Accessories › Edge banding). Kural = BANT TİPİ (panel tipi + kapak) × KENAR ROLÜ → bant kalınlığı
   (mm; 0 / yok = bantsız). Kenar rolü panelin o yüzünün baktığı gövde yüzü rolüdür (ön / arka / sol / sağ / üst / alt) — çıkarma ile oluşan
   yeni kenarlar da baktıkları role göre bant alır. Panel kendi kaydıyla ezebilir (VirtualFace.edgeBands). */
export type BandTypeId = PanelTypeId | 'door';
export type EdgeBandRule = Partial<Record<PanelEdgeDir, number>>;
export interface EdgeBandConfig {
  rules: Partial<Record<BandTypeId, EdgeBandRule>>;
  /** ÇENTİK kenarlarının bandı (tip × kenar rolü): mm · 0 = çentikte bant YOK. Kayıt yoksa çentik kenarı o roldeki ana kenarın kuralını izler. */
  notch?: Partial<Record<BandTypeId, EdgeBandRule>>;
  /** Hızlı seçim kalınlıkları (mm) · arayüzde seçili kalınlık ("fırça"). */
  presets: number[]; brush: number;
  /** İki panelin BİRLEŞTİĞİ kenara bant atılmaz — kural bant dese de (varsayılan açık). */
  skipJoints: boolean;
  /** Kesim ölçüsü = bitmiş ölçü − en dış kenarların bant kalınlıkları. */
  deduct: boolean;
}
const frontBand = (t = 1): EdgeBandRule => ({ front: t });
export const DEFAULT_EDGE_BANDS: EdgeBandConfig = {
  rules: {
    leftSide: frontBand(), rightSide: frontBand(), top: frontBand(), bottom: frontBand(), divider: frontBand(), fixedShelf: frontBand(), adjustableShelf: frontBand(),
    topFrontRailH: frontBand(), bottomFrontRailH: frontBand(), topFrontRailV: { bottom: 1 }, bottomFrontRailV: { top: 1 },
    columnSide: frontBand(), beamHoriz: frontBand(), door: { top: 1, bottom: 1, left: 1, right: 1 },
    // çekmece kasası: duvarların görünen üst kenarı
    drawerLeft: { top: 1 }, drawerRight: { top: 1 }, drawerFront: { top: 1 }, drawerBack: { top: 1 }, drawerDoor: { top: 1, bottom: 1, left: 1, right: 1 },
    // iç çekmece bölmesi: dikme ve ilave kabin panellerinin görünen ön kenarı
    bayUpright: frontBand(), bayCabSide: frontBand(), bayCabTop: frontBand(), bayCabBottom: frontBand(), bayCabRailH: frontBand(),
  },
  presets: [0.4, 0.8, 1, 2], brush: 1, skipJoints: true, deduct: true,
};
const bandMm = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(10, Math.round(n * 100) / 100) : 0; };
/** Kayıttan gelen kenar bandı ayarı → güncel biçim (kayıt yoksa varsayılan; 0 / bozuk değerler düşer). */
export function normalizeEdgeBandConfig(raw: Partial<EdgeBandConfig> | null | undefined): EdgeBandConfig {
  if (!raw || typeof raw !== 'object' || !raw.rules) return DEFAULT_EDGE_BANDS;
  const rules: EdgeBandConfig['rules'] = {};
  for (const [type, rule] of Object.entries(raw.rules as Record<string, Record<string, unknown> | undefined>)) {
    const edges: EdgeBandRule = {};
    for (const [edge, v] of Object.entries(rule ?? {})) { const mm = bandMm(v); if (mm > 0) edges[edge as PanelEdgeDir] = mm; }
    rules[type as BandTypeId] = edges;
  }
  const notch: NonNullable<EdgeBandConfig['notch']> = {};
  for (const [type, rule] of Object.entries((raw.notch ?? {}) as Record<string, Record<string, unknown> | undefined>)) {
    const edges: EdgeBandRule = {};
    for (const [edge, v] of Object.entries(rule ?? {})) if (v != null && Number.isFinite(Number(v))) edges[edge as PanelEdgeDir] = bandMm(v);
    if (Object.keys(edges).length) notch[type as BandTypeId] = edges;
  }
  const presets = [...new Set((Array.isArray(raw.presets) ? raw.presets : DEFAULT_EDGE_BANDS.presets).map(bandMm).filter(v => v > 0))].sort((x, y) => x - y).slice(0, 8);
  return {
    rules, ...(Object.keys(notch).length ? { notch } : {}), presets: presets.length ? presets : DEFAULT_EDGE_BANDS.presets, brush: bandMm(raw.brush) || presets[0] || DEFAULT_EDGE_BANDS.brush,
    skipJoints: raw.skipJoints !== false, deduct: raw.deduct !== false,
  };
}
/** Temsili birleşim: B paneli UCUYLA A panelinin yüzüne dayanır. bFace = B'nin geniş yüzü · bEdge = B'nin ucu (kalınlığı) · aFace = A'nın temas yüzü. */
export type ConnSurface = 'bFace' | 'bEdge' | 'aFace';
/** Delik: `along` = birleşim çizgisi boyunca bağlayıcı noktasından · `across` = bFace'te birleşimden B'nin içine, bEdge / aFace'te B kalınlığının ortasından. */
/** `fromFace` (yalnız bEdge / aFace): `across` kalınlığın ortasından DEĞİL, B'nin işlenen yüzünden kalınlığın içine ölçülür (yuvası yüzden
 *  açılan gövdeli bağlayıcılar — Linco, Cabineo, Fixt … — vida / mil ekseni yüze bağlıdır; panel kalınlığı değişse de yerinde kalır). */
export interface ConnHole { id: string; surface: ConnSurface; along: number; across: number; diameter: number; depth: number; fromFace?: boolean }
/** Çizim nesnesi — yüzey 2B koordinatında (x = along, y = across); Draft.Shape2 ile yapısal uyumlu. */
export type ConnShape =
  | { t: 'line'; a: { x: number; y: number }; b: { x: number; y: number } }
  | { t: 'circle'; c: { x: number; y: number }; r: number }
  | { t: 'pline'; v: Array<{ x: number; y: number }>; closed?: boolean };
/** Çizilmiş operasyon: 'pocket' = kapalı çevrenin içi `depth` kadar boşaltılır · 'line' = çizgi boyunca `width` çaplı takım `depth` derinlikte yürür. */
export type ConnOpType = 'pocket' | 'line';
/** `flange`: bu operasyon bağlayıcının FLANŞ yuvasıdır — yalnız flanş operasyonu açıkken kesilir (bkz. Connector.flange). */
export interface ConnOp { id: string; surface: ConnSurface; type: ConnOpType; depth: number; width: number; shapes: ConnShape[]; flange?: boolean }
/** Bağlayıcı modeli (aksesuar dosyası): delik gibi yüzeye yerleşir; modelin +Y'si yüzeyden DIŞARI bakar (`flip` → içeri), `inset` malzemeye gömme,
 *  `spin` yüzey normali etrafında dönüş (°). Deliklerden bağımsızdır. */
export interface ConnPart { id: string; modelId: string; surface: ConnSurface; along: number; across: number; inset: number; spin: number; flip?: boolean; layerId?: string | null; /** bkz. ConnHole.fromFace */ fromFace?: boolean;
  /** Model birleşim boyunca simetrik DEĞİL (önden kavrayan raf pimi): modelin yerel −Z ucu her zaman birleşimin BAŞINA (öne) bakar — çerçevenin ters
   *  döndüğü birleşimde (sol / sağ yan) aynalanır. */
  toStart?: boolean }
/** FLANŞ: gövdeli bağlayıcının üstündeki ince tabla. `on` = flanş yuvası açılır (flanş yüzeyle SIFIR) — kayıttaki ölçüler bu durumdur ·
 *  kapalı = yuva açılmaz, flanş yüzeyin ÜSTÜNDE kalır: bağlayıcı `depth` kadar yukarı kayar (modeller, gövde yuvasının derinliği, vida / mil
 *  delikleri — ConnectorService.connEff). */
export interface ConnFlange { on: boolean; depth: number }
export interface Connector {
  id: string; name: string; holes: ConnHole[]; ops: ConnOp[]; parts: ConnPart[]; tA?: number; tB?: number; createdAt: number;
  flange?: ConnFlange;
  /** Hazır katalog kaydı: marka · ürün kodu · not (kaynak / varsayım). `updatedAt` yoksa kullanıcı dokunmamıştır (katalog sürümüyle tazelenir). */
  brand?: string; code?: string; note?: string; updatedAt?: number;
  /** ESKİ: dizilim artık ayrı kayıt (ConnectorLayoutSet); açılışta çevrilir. */
  layout?: LegacyLayout;
}

/* ───────── ÇEKMECE KASASI (DrawerService · Accessories › Drawer box) ─────────
   Kasa = küçük bir referans küp + GERÇEK paneller: sol / sağ yan, ön, arka (gövde panelleri, sıra = köşe birleşimi) ve taban (alt yüzde
   arkalık grubu: çakma ya da kanallı). Kasa kendi sade sahnesinde ("atölye") kurulur; orada panellere oklar, çizim ve roller aynen uygulanır.
   Kütüphane kaydı ayarları + atölyedeki gövdenin tam dökümünü (snapshot) tutar; yeniden açılınca döküm geri yüklenir. */
export type DrawerBoxType = 'wood' | 'metal';
/** Kasanın dört duvarı (köşe birleşimi bunlar arasında). */
export type DrawerWallKey = 'left' | 'right' | 'front' | 'back';
/** VF işareti: duvarlar + KAPAK (kasanın önünde; ön duvar varsa onun önüne, yoksa ön duvarın yerine). SİNK kasada parçalar köşeleri
 *  DrawerService'in yazdığı iç panellerdir: arka iki parça (backL / backR), kertiği çeviren üç panel (notchL / notchR / notchF), U taban (bottom). */
export type DrawerPartKey = DrawerWallKey | 'door' | 'backL' | 'backR' | 'notchL' | 'notchR' | 'notchF' | 'bottom';
/** Arayüzdeki yuva (kullanıcının gördüğü parça): arka iki parçasıyla tek yuva, kertik panelleri üçü birlikte tek yuva. */
export type DrawerSlot = DrawerWallKey | 'door' | 'bottom' | 'notch';
/** KASA TÜRÜ (ahşap ve metal kutuda ortak): standart · kiler (önünde GİZLİ KAPAK: kasanın kendi parçası, dört yana ayrı büyür) ·
 *  sink (arkadan ortalı KERTİK: U kasa — sifon boşluğu). */
export type DrawerBoxKind = 'standard' | 'pantry' | 'sink';
/** SİNK KERTİĞİ: arkadan, enine ORTALI dikdörtgen boşluk. En ve derinlik ayrı ayrı iki yoldan verilir (karışık da olur):
 *  'size' = kertiğin kendi ölçüsü (`width` / `depth`) · 'rest' = kalan ölçü (`side` = iki yanda kalan, `front` = önde kalan).
 *  `walls` = kertiği çeviren üç panel (`pieces`: her biri ayrı kapanır) · köşeler AYRI AYRI: `backL/backR` = arka parça ↔ kertik yanı
 *  ('back' = arka parça geçer) · `frontL/frontR` = kertik önü ↔ kertik yanı ('cross' = kertik önü yan ucunun üzerinden geçer). */
export interface DrawerNotch {
  wMode: 'size' | 'rest'; width: number; side: number;
  dMode: 'size' | 'rest'; depth: number; front: number;
  walls: { on: boolean; thickness: number; pieces: { left: boolean; right: boolean; front: boolean } };
  joins: { backL: 'back' | 'notch'; backR: 'back' | 'notch'; frontL: 'side' | 'cross'; frontR: 'side' | 'cross' };
}
/** Köşeler (yukarıdan bakış, ön aşağıda): ön-sol · ön-sağ · arka-sol · arka-sağ. */
export type DrawerCornerKey = 'fl' | 'fr' | 'bl' | 'br';
/** Köşede hangi parça geçer: 'side' = yan boydan boya, ön / arka yanların arasında · 'cross' = ön / arka boydan boya, yan onların arasında. */
type DrawerJoin = 'side' | 'cross';
/** Eski (1. aşama) kayıtlarda tabanın tek bağlanışı — okunurken `rel`e çevrilir. */
type DrawerBottomMount = 'nailed' | 'grooved';
/** Tabanın BİR kenardaki birleşimi: 'groove' = taban o parçanın kanalına girer · 'nail' = parça tabanın ÜSTÜNE oturur (kısalır, taban altını
 *  örter) · 'butt' = taban parçanın iç yüzünde biter (yalnız kapak; kapak kısaltılamaz). */
export type DrawerBottomRel = 'groove' | 'nail' | 'butt';
export interface DrawerBoxConfig {
  type: DrawerBoxType;
  kind: DrawerBoxKind;
  parts: Record<DrawerWallKey, { on: boolean; thickness: number }>;
  joins: Record<DrawerCornerKey, DrawerJoin>;
  /** KAPAK: kasanın önünde `thickness` kadar, kasayı `overlay` kadar taşar (sol, sağ, üst, alt — hacmin dışına). Standart / sink kasada dolabın
   *  kapağının TEMSİLİDİR (yalnız "Show" denince, ayrı renkte görünür); kiler kasada kasanın kendi GİZLİ KAPAĞIDIR (gerçek parça). */
  door: { on: boolean; thickness: number; overlay: { left: number; right: number; top: number; bottom: number } };
  /** Sink kertiği (yalnız `kind: 'sink'` iken okunur). */
  notch: DrawerNotch;
  /** Taban: `rel` = kenar başına birleşim (ön duvar yoksa ön kenar kapağa bakar: `door`), `start` = kanal başlangıcı (yanların alt kenarından
   *  tabanın alt yüzüne; hiçbir kenar kanallı değilse 0), `inset` = kanala giriş, `clear` = kanal payı (above / below / depth). */
  bottom: {
    on: boolean; rel: Record<DrawerWallKey | 'door' | 'notch', DrawerBottomRel>; thickness: number; start: number; inset: number;
    clear: { above: number; below: number; depth: number };
    /** @deprecated 1. aşama kaydı — yalnız okunur. */ mount?: DrawerBottomMount;
  };
  /** KAPAK VİDALARI (ön panel ↔ kapak). */
  frontFix: DrawerFrontFix;
}
/** KAPAK VİDA DELİKLERİ: kasanın ÖN PANELİ ile önündeki kapak (standart / sink: dolabın çekmece kapağı · kiler: kasanın gizli kapağı) arasında.
 *  Delik çifti iki parçanın DEĞDİĞİ düzlemdedir: ön panele o yüzden içeri `frontD` × `frontDepth` (derinlik ≥ kalınlık = boydan boya), kapağa iç
 *  yüzünden `doorD` × `doorDepth`. Dizilim kasanın ölçüsünü izler (kasa dolaba yerleşince ölçü dolaptan gelir): sütunlar iki yandan `side` içeride
 *  (+ kasa `midFrom`'dan genişse ortada bir sütun; 0 = hiç), satırlar alttan `bottom` ve üstten `top` (`rows` 1 = tek satır, yüksekliğin ortasında).
 *  Ön paneli olmayan kasada delik açılmaz. */
export interface DrawerFrontFix {
  on: boolean; frontD: number; frontDepth: number; doorD: number; doorDepth: number;
  side: number; midFrom: number; rows: 1 | 2; bottom: number; top: number;
}
export const DRAWER_FRONT_FIX_DEFAULT: DrawerFrontFix = { on: false, frontD: 5, frontDepth: 18, doorD: 3, doorDepth: 12, side: 50, midFrom: 700, rows: 2, bottom: 35, top: 30 };
/** Kütüphanedeki kasa: `size` atölyedeki örnek küpün ölçüsü (kasa dolaba yerleşince ölçü dolaptan gelir, paneller küpü izler). */
export interface DrawerBox {
  id: string; name: string; config: DrawerBoxConfig; size: { w: number; h: number; d: number }; createdAt: number; updatedAt?: number;
  /** Atölyedeki gövdenin dökümü (DrawerService.BodySnapshot): VF'ler, panel adımları, çizimler, roller, taban grubu. */
  snapshot?: unknown;
}
/** Açık atölye: düzenlenen kasa + sahnedeki geçici gövde. `fresh` = henüz kütüphaneye yazılmamış yeni kasa. */
export interface DrawerEdit { boxId: string; shapeId: string; fresh: boolean; name: string }
export const DRAWER_NOTCH_DEFAULT: DrawerNotch = {
  wMode: 'size', width: 320, side: 290, dMode: 'size', depth: 230, front: 270,
  walls: { on: true, thickness: 16, pieces: { left: true, right: true, front: true } }, joins: { backL: 'back', backR: 'back', frontL: 'cross', frontR: 'cross' },
};
export const DRAWER_BOX_DEFAULTS: Record<DrawerBoxType, { config: DrawerBoxConfig; size: DrawerBox['size'] }> = {
  wood: {
    size: { w: 500, h: 150, d: 450 },
    config: {
      type: 'wood', kind: 'standard', notch: DRAWER_NOTCH_DEFAULT,
      parts: { left: { on: true, thickness: 16 }, right: { on: true, thickness: 16 }, front: { on: true, thickness: 16 }, back: { on: true, thickness: 16 } },
      joins: { fl: 'side', fr: 'side', bl: 'side', br: 'side' },
      door: { on: true, thickness: 18, overlay: { left: 20, right: 20, top: 30, bottom: 15 } }, frontFix: DRAWER_FRONT_FIX_DEFAULT,
      // Sık kullanılan kuruluş: yanlar kanallı, ön ve arka tabanın üstüne oturur.
      bottom: {
        on: true, rel: { left: 'groove', right: 'groove', front: 'nail', back: 'nail', door: 'groove', notch: 'groove' }, thickness: 8, start: 10, inset: 8,
        clear: { above: 0.5, below: 0.5, depth: 1 },
      },
    },
  },
  // Metal kutu: yalnız tahta TABAN ve ARKA. Yanlar metal profildir (panel değil — rayla birlikte gelir), tahta ön yok: kapak profillere bağlanır.
  metal: {
    size: { w: 500, h: 120, d: 450 },
    config: {
      type: 'metal', kind: 'standard', notch: DRAWER_NOTCH_DEFAULT,
      parts: { left: { on: false, thickness: 13 }, right: { on: false, thickness: 13 }, front: { on: false, thickness: 16 }, back: { on: true, thickness: 16 } },
      joins: { fl: 'side', fr: 'side', bl: 'side', br: 'side' },
      door: { on: true, thickness: 18, overlay: { left: 20, right: 20, top: 30, bottom: 15 } }, frontFix: DRAWER_FRONT_FIX_DEFAULT,
      bottom: {
        on: true, rel: { left: 'nail', right: 'nail', front: 'nail', back: 'nail', door: 'butt', notch: 'nail' }, thickness: 16, start: 10, inset: 8,
        clear: { above: 0.5, below: 0.5, depth: 1 },
      },
    },
  },
};

export const DEFAULT_QUICK_BODY: QuickBodyConfig = {
  base: 'plinth', thickness: 18,
  joins: { tl: 'side', tr: 'side', bl: 'side', br: 'side' },
  plinth: { height: 100, front: 0, rear: 50, rearPlinth: true },   // ön baza gövde önüyle aynı hizada, arka baza 50 mm içeride
  legs: { count: 0, height: 100, diameter: 50, side: 60, front: 60, rear: 60 },   // bazalıda ayak varsayılan yok; Legs tabanına geçince 4
  back: { enabled: true, placement: 'inner', thickness: 8, setback: 10, inset: 10, clear: { front: 0.5, back: 0.5, depth: 1 } },
  top: DEFAULT_RAILS, bottom: DEFAULT_RAILS,
};

/** ÇEKMECE KASASI SAHNESİ: atölye açıkken 3B tuval ana ekrandan alınır, çekmece arayüzünün (kenar çubuğu) İÇİNDEKİ sahne yuvasına oturur —
 *  kasa yalnız orada çizilir, oklar / taşıma / çizim orada yapılır. Ana ekranda kullanıcının sahnesinin DONMUŞ resmi kalır (`drawerBackdrop`).
 *  Sayılar çalışma alanına (tuvalin üst öğesi) göre piksel: x,y,w,h = sahne yuvası · gx,gy,gw,gh = yanındaki kılavuz sütunu (çizim paneli onun yerine açılır). */
interface DrawerStage { x: number; y: number; w: number; h: number; gx: number; gy: number; gw: number; gh: number }
export interface DrawerBackdrop { url: string; x: number; y: number; w: number; h: number }

/* ───────── ÇEKMECE RAYI (DrawerService · Accessories › Drawer rails) ─────────
   Ray = bir ray AİLESİ: tip (ahşap kasa / metal yanaklı), boylar, rayın KENDİ ölçüleri (metalin yüksekliği, vida hattı), vida delikleri ve kasanın
   raya NASIL OTURDUĞU (rayın parametresidir; kasa panellerinin kalınlığı dahil). Ray hep TEMSİLİ profille çizilir (model yüklenmez).
   RAY ÇERÇEVESİ (sol ray, önden bakılan dolapta): orijin = rayın SIFIRI = demirin EN ALTI, yan panelin İÇ yüzünde, rayın ön ucunda;
   +x boşluğa doğru · +y yukarı · +z öne (kapağa); ray −z yönünde arkaya uzanır. Sağ ray aynalanır. Ray sabittir — kasa ona göre oturur.
   ÜÇ TİP: 'wood' = gizli (alttan) ray, ahşap kasa üstüne oturur · 'metal' = metal yanaklı · 'telescopic' = bilyalı TELESKOPİK ray: kasanın
   YANINA vidalanır (yan boşluğun içinde durur), yine ahşap kasaya gider. Teleskopik rayda başvuru rayın YÜKSEKLİK MERKEZİdir (ray yükseklikleri
   17 / 27 / 35 / 43 / 45 / 46 … çok değişir): vida hattı merkezdedir, kasaya ya yanının tam ortasından ya da altından verilen ölçüyle bağlanır. */
export type DrawerRailType = DrawerBoxType | 'telescopic';
/** Rayın gittiği kasa tipi: teleskopik ray da ahşap kasaya gider. */
export const railBoxType = (t: DrawerRailType): DrawerBoxType => (t === 'metal' ? 'metal' : 'wood');
/** ARKA KANCA DELİĞİ (gizli ray): rayın arka ucundaki kanca kasanın ARKA panelinin arka yüzüne (arkalığa bakan yüz) delinen deliğe girer.
 *  `side` = kasa yanının İÇ yüzünden deliğin merkezine · `up` = kasa TABANININ ALTINDAN deliğin merkezine · çap / derinlik. Her iki yanda bir delik. */
export interface RailHook { on: boolean; d: number; depth: number; side: number; up: number }
/** VİDA DELİĞİ (rayın metalinde → dolabın yan paneline): `z` = rayın ön ucundan ARKAYA (mm). Yükseklik, çap, derinlik rayın ortak ölçüsüdür
 *  (`screwY`, `holeD`, `holeDepth`). `from` = delik yalnız bu boydaki ve daha uzun raylarda delinir (0 / yok = her boyda); `to` = önceki sürümün
 *  kaydından gelen üst sınır (0 / yok = sınırsız). Rayın boyunu aşan delik o boyda kendiliğinden atlanır. */
export interface RailHole { id: string; z: number; from?: number; to?: number }
export interface RailSize { id: string; length: number }
export interface DrawerRail {
  id: string; name: string; type: DrawerRailType; sizes: RailSize[]; layerId?: string | null; createdAt: number; updatedAt?: number;
  /** Çekmeceyle GELEN ray (yıldız): yeni çekmece bununla başlar; işaretli yoksa son kullanılan, o da yoksa ilk ray. */
  isDefault?: boolean;
  holes: RailHole[];
  /** yan paneldeki metalin (dik kanadın) yüksekliği · vida hattının rayın altından yüksekliği · vida deliğinin çapı ve derinliği */ railH: number; screwY: number; holeD: number; holeDepth: number;
  /** kasa panellerinin kalınlığı (ahşap: yan / ön / arka · metal: arka dik panel) · tabanın kalınlığı — yerleşen kasaya uygulanır */ panelT: number; bottomT: number;
  /** rayın ön ucu kapağın iç yüzünden bu kadar geride */ setback: number;
  /** kasanın (metalde tabanın) altı rayın altından bu kadar yukarıda */ lift: number;
  /** kasa derinliği = ray boyu − bu */ boxShorter: number;
  /** rayın arkasında kalması gereken en az boşluk; yetmezse bir alt boya inilir */ safety: number;
  /** AHŞAP: kasa ↔ gövde yan boşluğu (her yanda) · kasadaki taban kanalının başlangıcı */ sideGap: number; grooveStart: number;
  /** METAL: taban ↔ gövde · arka dik panel ↔ gövde yan boşluğu (her yanda) · taban arkadan bu kadar kısa */ bottomGap: number; backGap: number; bottomShorter: number;
  /** GİZLİ RAY: arka kanca deliği (kasanın arka paneline) */ hook: RailHook;
  /** TELESKOPİK: rayın kasa yanındaki yeri — 'center' = rayın merkezi kasa yanının TAM ORTASINDA · 'bottom' = rayın MERKEZİ kasanın altından
   *  `teleUp` yukarıda. (Ahşap / metalde okunmaz: orada `lift` geçerlidir.) */ teleAt: 'center' | 'bottom'; teleUp: number;
  /** TELESKOPİK: iç rayın KASA YANINA vida delikleri (`z` = rayın ön ucundan; hepsi rayın merkez hattında) · çap · derinlik */ boxHoles: RailHole[]; boxHoleD: number; boxHoleDepth: number;
  /** METAL YANAK (temsili): yanağın yüksekliği · tabanın ALTI yanağın alt kenarından bu kadar yukarıda (taban yanağın içine oturur). Yanağın alt
   *  kenarı ray çerçevesinde y = `lift` − `sideDrop`. */ sideH: number; sideDrop: number;
  /** METAL: ARKA panelin yüksekliği — ray takımı belirler, ÇEKMECE YÜKSEKLİĞİ SABİTTİR (kullanıcı seçmez; DrawerService.railFixedBoxH) ·
   *  arka ↔ taban birleşimi: 'on' = arka tabanın ÜSTÜNDE durur · 'behind' = arka tabanın altına kadar iner, taban ona DAYANIR. */ backH: number; backJoin: RailBackJoin;
  /** METAL: yanağın KAPAĞA açtığı delikler (ön bağlantı): `x` = dolabın yan panelinin iç yüzünden · `y` = yanağın alt kenarından; çap ve derinlik
   *  ortak. Her iki yanda aynalı delinir. */ frontHoles: RailFrontHole[]; frontD: number; frontDepth: number;
  /** METAL: BORDÜR (reling) — adet = liste boyu (0 / 1 / 2). Her bordürün kapaktaki deliği: `y` = yanağın alt kenarından; yandan mesafe, çap ve
   *  derinlik ortak. Bordür temsili çubuk olarak çizilir (kapaktan arka panele). */ galleries: RailGallery[]; galleryX: number; galleryD: number; galleryDepth: number;
  /** METAL: yanağın KABUL ETTİĞİ taban kalınlığı (çoğu sistemde 16). Taban (`bottomT`, varsayılan 18) bundan kalınsa iki yan kenarı ALT yüzden
   *  fark kadar İNCELTİLİR (kademe frezesi, her kenardan `thinW` genişliğinde): tabanın üstü ve yanaktaki yeri değişmez, ortası aşağı sarkar. */ fitT: number; thinW: number;
  /** METAL: GİZLİ (iç) ÇEKMECE — kapağa bağlanmaz, kapağın `innerBack` gerisinde durur; önünde metal ÖN PARÇA vardır: 'front' = kapalı ön parça ·
   *  'gallery' = alçak ön parça + üstünde enine bordür. Ön parçanın yüksekliği (yanağın alt kenarından) ve kalınlığı. */ inner: RailInner; innerBack: number; innerH: number; innerT: number;
  /** GİZLİ ÇEKMECE EŞİ: bu rayla yerleşmiş çekmecenin kapağının arkasına gizli (kiler) çekmece eklenince İLK gelen ray. Yoksa kendiliğinden
   *  seçilir (DrawerService.innerRailFor: aynı ailenin "inner drawer" rayı → kütüphanedeki ilk gizli ray → rayın kendisi). */
  innerRailId?: string | null;
}
type RailInner = 'none' | 'front' | 'gallery';
type RailBackJoin = 'on' | 'behind';
export interface RailFrontHole { id: string; x: number; y: number }
interface RailGallery { id: string; y: number }
/** Metal yanak alanlarının boş hâli (ahşap / teleskopik rayda okunmaz). */
const RAIL_METAL_NONE = {
  sideH: 84, sideDrop: 0, backH: 84, backJoin: 'on' as RailBackJoin, frontHoles: [] as RailFrontHole[], frontD: 10, frontDepth: 12,
  galleries: [] as RailGallery[], galleryX: 15.5, galleryD: 10, galleryDepth: 12,
  fitT: 16, thinW: 12, inner: 'none' as RailInner, innerBack: 20, innerH: 84, innerT: 12,
};
/** DOLABA YERLEŞMİŞ ÇEKMECE: bir çekmece kapağının (kapak ağacı yaprağı) arkasındaki ray çifti + kasa. Yer ve ölçü her üretimde dolaptan
 *  yeniden çözülür (DrawerService.solveDrawerUnit); kasa sahnede ayrı bir gövdedir (`bodyId`, parametresinde `drawerUnitId`). */
export interface DrawerUnit {
  id: string; shapeId: string; doorGroupId: string; leafId: string; railId: string; boxId: string;
  /** rayın altı kapağın alt kenarından bu kadar yukarıda */ frontBottom: number;
  boxHeight: number;
  /** en uzun denenecek ray boyu (yoksa en uzundan başlanır) */ maxLength: number | null;
  bodyId: string | null; createdAt: number;
}
/** Bir çekmecenin ayarı (yerleşmiş birimdeki alanların aynısı): ray · kasa · rayın altı kapağın altından ne kadar yukarıda · kasa yüksekliği
 *  (boş = kasanın kendi yüksekliği) · en uzun denenecek ray boyu. */
export interface DrawerPlan { railId: string | null; boxId: string | null; frontBottom: number; boxHeight: number | null; maxLength: number | null }
/** ÇEKMECE PANELİ (kapak kartının sağından açılır; `groupId` = kartın kapak grubu): önizlemede çekmece kapağının rozetine tıklanınca açılır,
 *  kolonun TÜM çekmecelerini yandan gösterir. `picks` = üzerinde çalışılan çekmeceler (1. tık komşu blok, 2. tık tek) · `last` = tıklanan kapak
 *  (yan görünüş onun kolonundan kesilir) · `plans` = BEKLEYEN ayarlar, yaprak → ayar (boş kapakta eklenecek çekmece, yerleşmişte değişen ayar;
 *  "Place" hepsini kurar, seçim değişse de kaybolmaz) · `defaults` = yeni çekmecenin başlangıç ayarı (son kullanılan). */
export interface DrawerFit {
  shapeId: string; groupId: string; picks: Array<{ groupId: string; leafId: string }>; last: { groupId: string; leafId: string; single: boolean } | null;
  /** kapak kartının satır numarası: çekmeceler önizlemedeki gibi adlanır (8.1, 8.2 …) */ label?: string;
  defaults: DrawerPlan; plans: Record<string, DrawerPlan>;
}
/* ───────── MENTEŞE (HardwareService · Accessories › Hinges / Hinge sets) ─────────
   MENTEŞE = tür (kapağın gövdeye göre durumu) + KAPAKTAKİ delikler (tas + iki vida) + GÖVDEDEKİ delikler (taban). Ray gibi hep TEMSİLİ
   modelle çizilir. FRENLİ / FRENSİZ menteşenin değil YERLEŞİMİN özelliğidir (aynı delikler; set dizilimde hangi menteşenin frenli olacağını söyler).
   SET = kurallar bütünü: hangi türe hangi menteşe + kapak boyuna göre kaç menteşe, nerelere, hangileri frenli. Kapak, kütüphanenin varsayılan
   setiyle kendiliğinden menteşelenir; kapak kartının yanından açılan panelde kapak özelinde değiştirilir (DoorGroup.hingeSetId / hinges). */
/** full = tam bini · half = yarım bini · inset = içerlek · blind = kör köşe (kapakla AYNI düzlemdeki kör panele bağlanır) ·
 *  fold = kırma kapak (kapaktan kapağa) · wide = robot (geniş açı) · angled = açılı (önü 135° kapaklar). */
export type HingeKind = 'full' | 'half' | 'inset' | 'blind' | 'fold' | 'wide' | 'angled';
/** Taban: cross = kanatlı (iki delik DİK, üst üste) · inline = "I" taban (iki delik YATAY, önden arkaya art arda). */
export type HingePlate = 'cross' | 'inline';
export interface Hinge {
  id: string; name: string; kind: HingeKind; layerId?: string | null; createdAt: number; updatedAt?: number;
  /** Hazır (katalog) menteşede: marka · ürün kodu · kaynak notu (hangi ölçü katalogdan, hangisi varsayım). Kullanıcının menteşesinde boş. */
  brand?: string; code?: string; note?: string;
  /** KAPAK: tas merkezinin kapak kenarından mesafesi · tas çapı / derinliği */ cupEdge: number; cupD: number; cupDepth: number;
  /** tas merkezi ↔ vida deliklerinin hattı (kapağın içine doğru) · iki vida arası · vida deliği çapı / derinliği */
  screwOff: number; screwGap: number; screwD: number; screwDepth: number;
  /** GÖVDE: taban tipi · ilk deliğin ÖNDEN mesafesi (içerlekte kapağın arka yüzünden, kör / kırmada bağlandığı parçanın kenarından) ·
   *  iki delik arası · çap / derinlik */
  plate: HingePlate; bodyFront: number; bodyGap: number; bodyD: number; bodyDepth: number;
}
/** DİZİLİM KİPİ: even = uçlardaki menteşeler uçtan `bottom` / `top` içeride, aradakiler EŞİT; sonra menteşe başına SAPMA (`dev[i]` mm, + üst uca doğru).
 *  gaps = ARALIKLAR raf boşlukları gibi (`gaps[0]` alt uç ↔ 1. menteşe … `gaps[count]` son menteşe ↔ üst uç): açık / pinli (`edited`, katsayıyla
 *  büyür) / kilitli (`locked`, sabit kalır) — PanelGroupService'in boşluk kuralları (rescaleGaps · applyGapEditProportional · cycleGapMode). */
export type HingeLayoutMode = 'even' | 'gaps';
/** Kapak boyu aralığı: `upTo` mm'ye KADAR (0 = sınırsız, son aralık) `count` menteşe; `soft[i]` = alttan i. menteşe frenli mi.
 *  `ref` = TEMSİLİ önizleme boyu (aralıklar o boyda yazılır; gerçek kapakta boya göre yeniden dağılır). */
export interface HingeRange { id: string; upTo: number; count: number; soft: boolean[]; mode?: HingeLayoutMode; dev?: number[]; gaps?: GapSpec[]; ref?: number }
export interface HingeSet {
  id: string; name: string; isDefault?: boolean; createdAt: number; updatedAt?: number;
  /** tür → menteşe kimliği (null / yok = o durumda menteşe atılmaz) */ byKind: Partial<Record<HingeKind, string | null>>;
  /** en üst / en alt menteşenin (tas merkezi) kapağın ucundan mesafesi; aradakiler eşit dağılır */ top: number; bottom: number;
  ranges: HingeRange[];
}
/** Menteşenin kenar boyunca yeri: `e` = 0 alt (sol) uçtan · 1 üst (sağ) uçtan `d` mm. */
export interface HingeSpot { e: 0 | 1; d: number }
/** Kapak özelinde elle ayar (hepsi isteğe bağlı; olmayan setten gelir): menteşesiz · tür · menteşe · adet · yerler (null = kendiliğinden) · frenli ·
 *  DİZİLİM (`mode` yazılıysa kapağın kendi dizilimi: eşit + sapma `dev` ya da aralıklar `gaps`). */
export interface DoorHingeSpec {
  off?: boolean; kind?: HingeKind; hingeId?: string; count?: number; pos?: Array<HingeSpot | null>; soft?: boolean[];
  mode?: HingeLayoutMode; dev?: number[]; gaps?: GapSpec[];
}
/** MENTEŞE PANELİ (kapak kartının sağından açılır): `pick` = üzerinde çalışılan kapak (`${yaprak}:${kanat}`). */
export interface HingeFit { shapeId: string; groupId: string; label?: string; pick: string | null }
/* ───────── KALKAR KAPAK MEKANİZMASI (HardwareService › 7 · Accessories › Lift systems) ─────────
   ÜÇ TİP — fold = KATLANARAK kalkar (iki parçalı ön: kol alt kapağa bağlanır; üst kapak menteşeli, iki kapak arası ara menteşe — bazı modellerde
   menteşe yok) · stay = PİSTON ve scissor = MAKAS (tek kapak; kapağı MENTEŞE taşır, menteşe bini durumuna göre setten gelir — ikisi yalnız
   doğru MODELE yönelsin diye ayrı tiptir) · lift = TEK KALKAR (mekanizma
   menteşe görevi görür: menteşe yok, sorulmaz).
   DELİKLER: gövdede YAN PANELİN iç yüzünde (`x` ön kenardan içeri · `y` üst panelin ALTINDAN aşağı — HER ZAMAN dolabın üstüne göre: dolap
   uzayınca mekanizma üstteki mesafesini korur), kapakta İÇ yüzde (`x` yandan · `y` üstten). Kapak deliklerinin başvurusu eksen başına seçilir:
   'cabinet' = kabinin iç köşesinden (yan panelin iç yüzü / üst panelin altı — bini değişse de mekanizmayla hizalı kalır; kataloglar böyle verir:
   "18 + bini") · 'door' = kapağın kendi kenarından. Katlanırda `door` ÜST kapak, `door2` ALT kapak (y: alt kapağın üst ya da alt kenarından). */
export type LiftKind = 'fold' | 'stay' | 'scissor' | 'lift';
export interface LiftHole { id: string; x: number; y: number; d: number; depth: number }
export type LiftHingeMode = 'none' | 'set' | 'own';
export type LiftRef = 'cabinet' | 'door';
/** Menteşenin delik ölçüleri (Hinge'in sayısal alanları) — katlanırın "kendi menteşesi" için mekanizmanın içinde tutulur. */
export type HingeHoles = Pick<Hinge, 'cupEdge' | 'cupD' | 'cupDepth' | 'screwOff' | 'screwGap' | 'screwD' | 'screwDepth' | 'plate' | 'bodyFront' | 'bodyGap' | 'bodyD' | 'bodyDepth'>;
export interface Lift {
  id: string; name: string; kind: LiftKind; brand?: string; code?: string; note?: string; layerId?: string | null; createdAt: number; updatedAt?: number;
  /** o kapak tipinin VARSAYILANI: fold → katlanır kapak · stay / lift → kalkar kapak (ikisi tek havuz) */ isDefault?: boolean;
  body: LiftHole[];
  door: LiftHole[]; door2: LiftHole[]; xRef: LiftRef; yRef: LiftRef; /** alt kapakta y hangi kenardan */ door2From: 'top' | 'bottom';
  /** MENTEŞE: none = yok · set = menteşe setinden (bini durumuna göre) · own = aşağıdaki delik ölçüleriyle (üst menteşe · ara menteşe) */
  hinge: LiftHingeMode; topHinge: HingeHoles; midHinge: HingeHoles;
  /** KAÇ MEKANİZMA: kapak genişliği bu ölçüden itibaren İKİ (0 = hep iki) · tekken hangi yanda */ twoFrom: number; single: 'left' | 'right';
  /** BİNİ FARKI (menteşeli mekanizmalar; katalogdaki "+ K": menteşe kolunun kırımı): kapak üst panele YARIM biniyorsa / İÇTEyse gövde delikleri ve
   *  kabine göre ölçülen kapak delikleri bu kadar AŞAĞI iner (Blum HK-XS: 9.5 / 18 · Samet Slim-Mech: 9 / 18). Tam binide 0. */
  halfAdd: number; insetAdd: number;
  /** Katalog sınırları (0 = sınır yok): dışına çıkılırsa uyarı. */ minH: number; maxH: number; maxW: number;
  /** temsili modelin gövdesi: derinlik boyunca · yükseklik · kalınlık */ size: [number, number, number];
}
/** Kapak özelinde elle ayar (olmayan mekanizmadan gelir): mekanizmasız · mekanizma · adet · tek ise yan · menteşe. */
export interface DoorLiftSpec { off?: boolean; liftId?: string; count?: 1 | 2; side?: 'left' | 'right'; hinge?: LiftHingeMode }
/** KALKAR PANELİ (kapak kartının sağından açılır): `pick` = üzerinde çalışılan yaprak. */
export interface LiftFit { shapeId: string; groupId: string; label?: string; pick: string | null }
/* ───────── KULPLAR (HardwareService › KULPLAR · sol yuvada "Handles" sekmesi) ─────────
   KULP = model + KAPAĞA açılan delikler. Model iki tip: 'rep' = TEMSİLİ (çubuk · köprü · düğme; yalnız ölçüler) · 'model' = KENDİ MODELİ (DWG / DXF /
   STL / STEP …). Kulp çerçevesi: x = kulpun BOYU, y = ENİ, z = kapaktan DIŞARI; orijin kulpun kapağa oturan yüzünün ortası.
   DELİKLER o yüzde: 1. delik BAŞVURU'dur (x, y kulpun ortasından), sonraki delikler 1. DELİKTEN ölçülür (ör. 128 mm aks). Ø · derinlik (0 = boydan boya).
   MODEL katalogdan seçilip sahneye / alt dolaplara / üst dolaplara / modüle / karta UYGULANIR (Handles sekmesi).
   YER kapak kartında seçilir: kapağın önden görünüşünde YEDİ NOKTA (üst sol · üst orta · üst sağ · tam orta · alt sol · alt orta · alt sağ). Menteşe
   tarafındaki noktalar kapalıdır (kart "All points" ile açar); katlanır kapakta yalnız alt kanadın alt ortası. Kapak başına 0 · 1 · 2 kulp. */
export type HandleKind = 'rep' | 'model';
export type HandleShape = 'bar' | 'bridge' | 'knob';
export interface HandleHole { id: string; x: number; y: number; d: number; depth: number }
export interface Handle {
  id: string; name: string; kind: HandleKind; brand?: string; code?: string; note?: string; layerId?: string | null; createdAt: number; updatedAt?: number;
  /** SAHNENİN kulpu: kulp seçilmemiş kapaklara kendiliğinden gelir (yoksa kapaklar kulpsuz kalır) — Handles sekmesinde "Whole scene" yazar */ isDefault?: boolean;
  /** temsili model: biçim + boy · en (düğmede çap) · kapaktan çıkıntı */ shape: HandleShape; size: [number, number, number];
  /** kendi modeli: içe aktarılan dosya + duruşu — hangi model ekseni kapaktan DIŞARI bakar · ters · boy / en yer değiştirir */
  modelId?: string | null; out?: 'x' | 'y' | 'z'; flip?: boolean; swap?: boolean;
  holes: HandleHole[];
}
/** Kapaktaki yedi kulp noktası (ekrana göre): t / b = üst / alt · l / c / r = sol / orta / sağ · c = tam orta. */
export type HandlePoint = 'tl' | 'tc' | 'tr' | 'c' | 'bl' | 'bc' | 'br';
/** KULP PAYLARI (kapak sınıfına göre): `orient` auto = yan köşelerde dik, öbür noktalarda yatık · `edgeGap` yan kenardan · `endGap` üst / alt kenardan
 *  (ikisi de kapak kenarından KULPUN en yakın kenarına). */
export interface HandleRule { orient: 'auto' | 'v' | 'h'; edgeGap: number; endGap: number }
/** Kural hangi kapaklara: door = sol / sağ / çift kapak · flap = kalkar / katlanır / düşer kapak · drawer = çekmece önü. */
export type HandleCat = 'door' | 'flap' | 'drawer';
/** Tek kayıt (ayar): kütüphane değil — Handles sekmesinin "Distances" bölümü yazar. */
export interface HandlePlace { id: string; name: string; createdAt: number; updatedAt?: number; rules: Record<HandleCat, HandleRule> }
/** Kapak özelinde: `n` kulp sayısı (yok = 1) · `pts` seçilen noktalar (yok = menteşe yönüne göre kendiliğinden) · `handleId` o kapağa başka kulp. */
export interface DoorHandleSpec { n?: 0 | 1 | 2; pts?: HandlePoint[]; /** kapağa özel model; null = bu kapakta model yok (yeri durur) */ handleId?: string | null }
/* ───────── ASKI APARATI (HardwareService · Accessories › Hangers) ─────────
   Dolabı duvara asan aparat; YAN PANEL ile ARKALIK arasındaki köşeye yerleşir (solda sol yan panel, sağda sağ yan panel).
   İKİ TİP — inner = İÇ: gövdesi dolabın içinde, arkalığın ÖNÜNDE durur; kancası arkalıktan geçer (arkalık KERTİLİR) ·
   outer = DIŞ (gizli): arkalığın ARKASINDA, arkalık ile duvar arasındaki payda durur; içeriden yalnız ayar delikleri görünür (arkalığa DELİK).
   YAN PANEL DELİKLERİ (`side`): `x` derinlik boyunca — `xRef` 'edge' = yan panelin ARKA kenarından içeri · 'back' = arkalıktan (iç tipte
   arkalığın ÖN yüzünden öne, dış tipte ARKA yüzünden arkaya; kataloglar böyle verir: arkalık nerede olursa olsun aparat ona yaslanır) ·
   `y` üst panelin ALTINDAN aşağı.
   ARKALIK (`cut`): none · notch = KERTİK (köşede; `notchW` yan panelin iç yüzünden, `notchH` üst panelin altından) · holes = DELİK
   (`backHoles`: `x` yan panelin iç yüzünden, `y` üst panelin altından, `d` çap, `len` > 0 ise o boyda DİK kanal / oval delik).
   Aparat aşağı kaydırılınca (alt köşe / serbest) delikler, kertik ve model birlikte kayar. */
export type HangerKind = 'inner' | 'outer';
export type HangerXRef = 'edge' | 'back';
export type HangerCut = 'none' | 'notch' | 'holes';
export interface HangerHole { id: string; x: number; y: number; d: number; depth: number }
export interface HangerBackHole { id: string; x: number; y: number; d: number; len: number }
export interface Hanger {
  id: string; name: string; kind: HangerKind; brand?: string; code?: string; note?: string; layerId?: string | null; createdAt: number; updatedAt?: number;
  /** VARSAYILAN: dolap asılınca kendiliğinden bu aparat gelir (tek). */ isDefault?: boolean;
  side: HangerHole[]; xRef: HangerXRef;
  cut: HangerCut; notchW: number; notchH: number; backHoles: HangerBackHole[];
  /** DIŞ tipte arkalığın arkasında gereken en az pay (0 = denetim yok): azsa uyarı. */ minGap: number;
  /** temsili gövde: derinlik boyunca · yükseklik · kalınlık (alt köşede aparat bu yükseklikle alt panele oturur) */ size: [number, number, number];
}
/** ARKALIK özelinde askı ayarı: hangi aparat (yoksa varsayılan) · hangi köşeler (üst sol / sağ varsayılan) · üsttekiler ne kadar AŞAĞI (`drop`),
 *  alttakiler ne kadar YUKARI (`rise`). */
export interface BackHangerSpec { hangerId?: string; tl?: boolean; tr?: boolean; bl?: boolean; br?: boolean; drop?: number; rise?: number }
/** ASKI PANELİ (arkalık kartının sağından açılır). */
export interface HangerFit { shapeId: string; groupId: string; label?: string }
const RAIL_HOOK_OFF: RailHook = { on: false, d: 6, depth: 10, side: 7, up: 11 };
const RAIL_TELE_NONE = { teleAt: 'center' as const, teleUp: 40, boxHoleD: 3, boxHoleDepth: 10 };
export const DRAWER_RAIL_DEFAULTS: Record<DrawerRailType, Omit<DrawerRail, 'id' | 'name' | 'sizes' | 'createdAt' | 'holes' | 'boxHoles'>> = {
  // Gizli (alttan) ray: kasa iç genişliği = iç ölçü − 42 → 16 mm yanla her yanda 5; kasa boyu = ray − 10; taban girintisi 13; arkada 3.
  // Kasa yanı rayın yatay kolunun hemen üstünde durur (2 mm); vida hattı taşıyıcının üstünde kalan kanatta.
  wood: { type: 'wood', railH: 38, screwY: 20, holeD: 5, holeDepth: 12, panelT: 16, bottomT: 8, setback: 3, lift: 2, boxShorter: 10, safety: 3, sideGap: 5, grooveStart: 13, bottomGap: 37.5, backGap: 43.5, bottomShorter: 0,
    // Kanca deliği (Blum TANDEM / Hettich Quadro ortak ölçüsü): Ø6 × 10, yanın iç yüzünden 7, tabanın altından 11.
    hook: { ...RAIL_HOOK_OFF, on: true }, ...RAIL_TELE_NONE, ...RAIL_METAL_NONE },
  // Metal yanaklı (Blum TANDEMBOX M ölçüleri): taban = iç ölçü − 75, arka = iç ölçü − 87, taban boyu = ray − 24 ve arka tabanın ARKASINDA
  // (kasa boyu = ray − 8); yanak 83.6, arka 84 (çekmece yüksekliği sabit); kapağa Ø10 × 12 iki delik, yandan 15.5; arkada 3.
  // Taban ve arka 18 mm (atölyenin levhası); yanak 16 mm kabul eder → taban kenarları 2 mm inceltilir. Kasa boyu = ray − 24 + arka (18) = ray − 6.
  metal: { type: 'metal', railH: 40, screwY: 26, holeD: 5, holeDepth: 12, panelT: 18, bottomT: 18, setback: 3, lift: 14.2, boxShorter: 6, safety: 3, sideGap: 5, grooveStart: 13, bottomGap: 37.5, backGap: 43.5, bottomShorter: 0, hook: RAIL_HOOK_OFF, ...RAIL_TELE_NONE,
    ...RAIL_METAL_NONE, sideH: 83.6, backH: 84, backJoin: 'behind', frontHoles: [{ id: 'fh1', x: 15.5, y: 47.5 }, { id: 'fh2', x: 15.5, y: 79.5 }] },
  // Teleskopik (bilyalı, yandan): 45 × 12.7 mm profil; kasa = iç ölçü − 26 (her yanda 13), kasa boyu = ray boyu, ray dolabın önünden 2 mm geride,
  // arkada en az 3 (Samet SO Class kılavuzu; Hettich KA 5632: 46 × 12.7, KT = NL + 4). Vidalar rayın merkez hattında; iz deliği Ø3.
  telescopic: { type: 'telescopic', railH: 45, screwY: 22.5, holeD: 3, holeDepth: 10, panelT: 16, bottomT: 8, setback: 2, lift: 0, boxShorter: 0, safety: 3, sideGap: 13, grooveStart: 13,
    bottomGap: 37.5, backGap: 43.5, bottomShorter: 0, hook: RAIL_HOOK_OFF, ...RAIL_TELE_NONE, ...RAIL_METAL_NONE },
};
/** Yeni ray bu boylarla gelir (250 … 550, 50'şer); `RAIL_LENGTHS_MORE` = tek tıkla eklenebilen öteki yaygın boylar. Her boy eklenip çıkarılabilir. */
export const RAIL_LENGTHS = [250, 300, 350, 400, 450, 500, 550];
export const RAIL_LENGTHS_MORE = [270, 600, 650, 700];
export interface Shape {
  id: string; type: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  geometry: THREE.BufferGeometry;
  color?: string;
  parameters: Record<string, any>;
  replicadShape?: any;
  /** Arkalık kanalı / delik açılmış panelde KESİLMEMİŞ mesh (ayak izi / damga için; userData.groovedUuid = eşleştiği `geometry`). */
  ungroovedGeometry?: THREE.BufferGeometry;
  /** Panele işlenen delikler (aksesuar kaynaklı; PanelEngine son geçişte yazar) — üretim listesi. */
  holes?: PanelHole[];
  isolated?: boolean;
  groupId?: string;
  isReferenceBox?: boolean;
}

export enum CameraType { PERSPECTIVE = 'perspective', ORTHOGRAPHIC = 'orthographic' }
export enum Tool {
  SELECT = 'Select', MOVE = 'Move', ROTATE = 'Rotate', SCALE = 'Scale',
  POINT_TO_POINT_MOVE = 'Point to Point Move',
  POLYLINE = 'Polyline', POLYLINE_EDIT = 'Polyline Edit',
  RECTANGLE = 'Rectangle', CIRCLE = 'Circle', DIMENSION = 'Dimension',
}
/** RENDER: dolu görünüm + gerçek zamanlı ışın izleme (RenderMode.tsx). Raster tarafında SOLID gibi davranır. */
export enum ViewMode { WIREFRAME = 'wireframe', SOLID = 'solid', XRAY = 'xray', RENDER = 'render' }
export enum SnapType {
  ENDPOINT = 'endpoint', MIDPOINT = 'midpoint', CENTER = 'center', QUADRANT = 'quadrant',
  PERPENDICULAR = 'perpendicular', INTERSECTION = 'intersection', TANGENT = 'tangent', NEAREST = 'nearest',
}
export enum OrthoMode { ON = 'on', OFF = 'off' }

/** Durum çubuğu tuş ipucu: tuş / fare hareketi + ne yaptığı ("Enter" → "apply"). */
export type GuideKey = { k: string; t: string };
/** Durum çubuğu YÖNLENDİRİCİSİ (sahne araçları + yerleştirme / düzenleme kipleri): araç adı, tip, adımlar (bitti · şimdi · sıradaki),
 *  şimdi ne yapılacağı ve tuş ipuçları. `note`: imlecin üzerinde durduğu şeyin açıklaması — yönergenin yerine geçici yazılır. */
export type SceneToolStatus = {
  label: string; type: 'fixed' | 'dyn' | 'ref' | null; text: string;
  steps?: string[]; /** şimdiki adım; `steps.length` = hepsi bitti */ step?: number; note?: string | null; keys?: GuideKey[];
  /** komut değil (ör. gövde ayarları): durum çubuğu komut rengine dönmez */ calm?: boolean;
};
export type RefFacePick = { panelId: string; faceGroupIndex: number; normalWorld: Vec3; pointWorld: Vec3; /** eğri (bombeli) yüz: yalnız panel Extrude / Dimensions edit referansı */ curved?: boolean };

interface PanelPick {
  shapeId: string; /** panel yüzleri (VF kimliği), ışın sırasıyla */ ids: string[]; /** seçili olan */ at: number;
  /** tıklanan nokta (dünya) */ p: [number, number, number];
  /** dolabın yanındaki resim şeridi görünüyor (boşluğa tıkta kapanır; listedeki çerçeveler kalır) */ open: boolean;
}

/** SKETCH YÜZ SEÇİMİ: tıklanan noktanın altındaki
 *  YÜZLER — önce panel yüzleri (önden arkaya), sonra gövdenin (referans kübün) yüzleri. Resimleri Panel kipindeki şeritte çizilir
 *  (ModuleTools.PanelPickStrip). Burada yalnız kimlik + ad durur; boyanacak geometri `facePickGeo`da (DraftView yazar). */
export interface FacePickList { /** modül (gövde) */ shapeId: string; ids: string[]; names: string[]; at: number; p: [number, number, number] }
/** Yüz adayının resimde boyanacak geometrisi: yüz (sahibinin yerelinde) + sahibinin dünya matrisi; gövde yüzünde kübün kendisi (kenarları çizilir). */
export const facePickGeo = new Map<string, { face: THREE.BufferGeometry; matrix: THREE.Matrix4; cube?: THREE.BufferGeometry }>();

interface FaceRoleMenuAt { shapeId: string; gi: number; at: { left: number; right: number; top: number; bottom: number } }
export interface AppState {
  shapes: Shape[];
  addShape: (shape: Shape) => void;
  updateShape: (id: string, updates: Partial<Shape>) => void;
  deleteShape: (id: string) => void;
  exitIsolation: () => void;
  selectedShapeId: string | null; selectShape: (id: string | null) => void;
  secondarySelectedShapeId: string | null; selectSecondaryShape: (id: string | null) => void;
  createGroup: (primaryId: string, secondaryId: string) => void;

  activeTool: Tool; setActiveTool: (t: Tool) => void;
  cameraType: CameraType; setCameraType: (t: CameraType) => void;
  viewMode: ViewMode; setViewMode: (m: ViewMode) => void;
  orthoMode: OrthoMode; toggleOrthoMode: () => void;
  /** Uygulama geneli nesne yakalama: ana anahtar + kipler (2B çizim, ileride panel yerleşimi vb. aynı kaynağı okur). */
  snapEnabled: boolean; setSnapEnabled: (b: boolean) => void;
  snapSettings: Record<SnapType, boolean>; toggleSnapSetting: (t: SnapType) => void;
  opencascadeLoading: boolean; setOpenCascadeLoading: (l: boolean) => void;

  /** Gövdenin (referans küpün) çerçeve çizgileri. false = OTOMATİK: paneli olan gövdede çizilmez, panelsiz gövdede çizilir. true = kullanıcı
   *  özellikle açtı: kapatana dek her gövdede çizilir (tercih saklanır). */
  showOutlines: boolean; setShowOutlines: (b: boolean) => void;
  selectedPanelRow: number | string | null;
  selectedPanelRowParentId: string | null;
  setSelectedPanelRow: (i: number | string | null, parentId?: string | null) => void;
  panelSelectMode: boolean; setPanelSelectMode: (b: boolean) => void;
  /** Panel kipinde tıklanan noktanın ALTINDAKİ bütün parçalar (önden arkaya). Doluyken liste açık kalır (kart açılmaz), adaylar çerçevelenir;
   *  başka her seçim bunu düşürür (NO_GROUP_SEL). */
  panelPick: PanelPick | null; pickPanel: (p: PanelPick) => void; hidePanelPick: () => void;
  /** Aday resmin üzerine gelindi: o parça (Sketch yüz seçiminde o yüz) sahnede önizlenir. */
  panelPickHover: string | null; setPanelPickHover: (vfId: string | null) => void;
  /** Sketch yüz seçiminde tıklanan yerin altındaki yüzler (yüz seçimi bitince null). */
  facePick: FacePickList | null; setFacePick: (p: FacePickList | null) => void;
  /** ODAK: çift tıklanan modül sahnede yalnız kalır (ötekiler flulaşır — Scene.MainPass). `null` = odak yok. */
  focusId: string | null; setFocus: (id: string | null) => void;
  /** Odakta sahnenin gerisi: true = kamera odağı dışında (flu + loş), false = olduğu gibi net. Düzenleme ikisinde de açık kalır; tercih saklanır. */
  focusBlur: boolean; setFocusBlur: (b: boolean) => void;
  /** İZOLE: odaktayken sahnede yalnız düzenlenen modül kalır (öteki modüller, mekân, zemin gölgesi çizilmez). Kapatana dek (oturum boyunca) açık kalır;
   *  Focus düğmesi / kaydırıcısı kullanılınca kapanır. */
  focusSolo: boolean; setFocusSolo: (b: boolean) => void;
  /** Odak vurgusunun gücü, 1…100 (arka planın flulaşma / geri çekilme oranı). Son ayarlanan değer saklanır; 0 verilirse vurgu kapanır, değer kalır. */
  focusLevel: number; setFocusLevel: (n: number, /** yalnız değer: modül odağının aç / kapat tercihi değişmez (Sketch'teki vurgu) */ only?: boolean) => void;
  /** Katalogdan "Edit module" ile sahnede GEÇİCİ açılan gövde: çizim dosyasına yazılmaz, silinmez, taşınmaz (CatalogService › DÜZENLEME). */
  tempBodyId: string | null;
  /** Sol kenar çubuğu ↔ sahne: `sidebarOpenTick` artınca şerit açılır (gövdeye çift tık); `sidebarInset` = sabitli açık şeridin genişliği —
   *  3B görünüm soldan o kadar daralır (yüzen / kapalı panelde 0). */
  sidebarOpenTick: number; requestSidebarOpen: () => void;
  /** Sol sekme şeridinden (SideTabs) kapatma isteği: sola yaslı şerit kapanır (Space / Sketch açılınca da). */
  sidebarCloseTick: number; requestSidebarClose: () => void;
  sidebarInset: number; setSidebarInset: (px: number) => void;
  /** Sahne extrude aracı (Assembly › panel satırı › Extrude): okların çizildiği panel. null = araç kapalı. Kapanınca o paneldeki yüz extrude da düşer. */
  sceneExtrudePanelId: string | null;
  /** Aynı okların ikinci kipi — Dimensions edit: adımlar düzlem kaydırma olarak yazılır (`ExtrudeStep.plane`; komşu yüzler uzar, yeni yüz doğmaz). */
  sceneExtrudePlane: boolean;
  setSceneExtrudePanelId: (id: string | null, plane?: boolean) => void;
  /** Sahne extrude'un durum çubuğu satırı: üzerine gelinen / seçili okun tipi ve ne yaptığı (Scene yazar, StatusBar çizer). */
  sceneExStatus: SceneToolStatus | null;
  setSceneExStatus: (s: SceneToolStatus | null) => void;

  panelGroups: PanelGroup[];
  addPanelGroup: (g: PanelGroup) => void;
  updatePanelGroup: (id: string, u: Partial<PanelGroup>) => void;
  deletePanelGroup: (id: string) => void;
  /** Grup seçimi = "tüm panelleri seç" (satır seçimiyle karşılıklı dışlayıcı). */
  selectedPanelGroupId: string | null; setSelectedPanelGroupId: (id: string | null) => void;
  /** Hacim seçme modu. groupId verilirse yeniden seçim: hacmi yalnız sırada gruptan önce gelen paneller sınırlar. */
  volumePickMode: 'shelf' | 'divider' | null; setVolumePickMode: (m: 'shelf' | 'divider' | null, groupId?: string | null, adjustable?: boolean, bay?: boolean) => void;
  /** Hacim seçimi İÇ ÇEKMECE BÖLMESİ için açık (raydaki "Inner drawers"): onaylanınca dikme atılmaz, sihirbaz açılır (bayDraft). */
  volumePickBay: boolean;
  bayDraft: BayDraft | null; setBayDraft: (d: BayDraft | null) => void;
  volumePickGroupId: string | null;
  /** Raf aracı HAREKETLİ RAF olarak açık (raydaki "Adjustable shelf"): roller hareketli raflar, şeritte pim sırası. */
  volumePickAdjustable: boolean;
  /** Yerleştirilecek hareketli rafın pim sırası (son kullanılan kalır). */
  placementPinRow: PinRow; setPlacementPinRow: (r: Partial<PinRow>) => void;
  /** Yerleştirilecek hareketli rafın boşlukları (girilmeyen değer rolün varsayılanından gelir; araç her açılışta sıfırlanır). */
  placementClearance: Partial<ShelfClearance>; setPlacementClearance: (c: Partial<ShelfClearance>) => void;
  volumePickCandidates: CavityPick[]; volumePickIndex: number;
  setVolumePick: (c: CavityPick[], i: number) => void;
  /** VF'leri verilen VF'nin hemen ARKASINA ekler (grup üyeleri bitişik kalsın). */
  insertVirtualFacesAfter: (afterId: string | null, vfs: VirtualFace[]) => void;

  doorGroups: DoorGroup[];
  addDoorGroup: (g: DoorGroup) => void;
  updateDoorGroup: (id: string, u: Partial<DoorGroup>) => void;
  deleteDoorGroup: (id: string) => void;
  selectedDoorGroupId: string | null; setSelectedDoorGroupId: (id: string | null) => void;
  /** Kapak seçme modu (adaylar kapak-sınırı panellerden kurulur). */
  doorPickMode: boolean; setDoorPickMode: (b: boolean) => void;
  /** PANEL REF modu: tıklanan kapak-sınırı dikme/rafın ortasından kapak bölünür. */
  doorRefPickGroupId: string | null; setDoorRefPickGroupId: (id: string | null) => void;
  doorPickCandidates: DoorPick[]; doorPickIndex: number;
  setDoorPick: (c: DoorPick[], i: number) => void;
  doorPickPlacement: 'outer' | 'inner'; setDoorPickPlacement: (p: 'outer' | 'inner') => void;

  // ARKALIK (BackService) — kapaktan bağımsız dilim.
  backGroups: BackGroup[];
  addBackGroup: (g: BackGroup) => void;
  updateBackGroup: (id: string, u: Partial<BackGroup>) => void;
  deleteBackGroup: (id: string) => void;
  selectedBackGroupId: string | null; setSelectedBackGroupId: (id: string | null) => void;
  /** Şemada seçili arkalık parçalarının VF'leri: 3B'de yalnız bunlar vurgulanır (boş → grup seçiliyse tüm üyeler). */
  backFocusVfIds: string[]; setBackFocusVfIds: (ids: string[]) => void;
  /** Arkalık seçme modu: tıklama gövdenin ARKA yüzüne taşınır, adaylar arkalık-sınırı panellerden kurulur. */
  backPickMode: boolean; setBackPickMode: (b: boolean) => void;
  /** PANEL REF modu: tıklanan arkalık-sınırı dikme/rafın ortasından arkalık bölünür. */
  backRefPickGroupId: string | null; setBackRefPickGroupId: (id: string | null) => void;
  backPickCandidates: BackPick[]; backPickIndex: number;
  setBackPick: (c: BackPick[], i: number) => void;

  /* BAZA AYAĞI SETLERİ (PlinthService): gövdeden bağımsız setler; seçme modu raf/dikme gibi hacim tıklamasıyla. */
  plinthSets: PlinthSet[];
  addPlinthSet: (s: PlinthSet) => void; updatePlinthSet: (id: string, u: Partial<PlinthSet>) => void; deletePlinthSet: (id: string) => void;
  plinthPickMode: boolean; setPlinthPickMode: (b: boolean) => void;
  plinthPickCandidates: PlinthPick[]; plinthPickIndex: number; setPlinthPick: (c: PlinthPick[], i: number) => void;
  /** Aday hacmin varsayılan yüksekliği (mm). */
  plinthPickHeight: number; setPlinthPickHeight: (h: number) => void;
  /** Yerleştirmede kullanılacak ayak seti (LegPreset id; null = yerleşik ayak, varsayılan düzen). */
  plinthPickPresetId: string | null; setPlinthPickPresetId: (id: string | null) => void;
  /** Yerleştirmede kullanılacak AYAK (LegModel id; null = yıldızlı ayak). */
  plinthPickLegId: string | null; setPlinthPickLegId: (id: string | null) => void;
  /** Gövde yüz rolleri: "Show face roles" açıkken liste ve sahnede tıklanabilir rol rozetleri (iki yön de store'dan). */
  showFaceRoles: boolean; setShowFaceRoles: (b: boolean) => void;
  /** Sahnede açık rol listesi: hangi yüz, ekranda nereden açılıyor (Ui.FaceRoleMenu). Açıkken yüz vurgulu kalır. */
  faceRoleMenu: FaceRoleMenuAt | null; setFaceRoleMenu: (m: FaceRoleMenuAt | null) => void;
  faceRoleHover: { shapeId: string; gi: number } | null; setFaceRoleHover: (h: { shapeId: string; gi: number } | null) => void;

  /* AKSESUAR KÜTÜPHANESİ (AccessoryService): modeller / ayak modelleri / ayak setleri — IndexedDB'den yüklenir, burada canlı kopya. */
  accessoryModels: AccessoryModel[]; legModels: LegModel[]; legPresets: LegPreset[]; accessoryLayers: AccessoryLayer[];
  setAccessoryLibrary: (lib: { accessoryModels?: AccessoryModel[]; legModels?: LegModel[]; legPresets?: LegPreset[]; accessoryLayers?: AccessoryLayer[] }) => void;
  upsertAccessoryModel: (m: AccessoryModel) => void; removeAccessoryModel: (id: string) => void;
  upsertLegModel: (m: LegModel) => void; removeLegModel: (id: string) => void;
  upsertLegPreset: (p: LegPreset) => void; removeLegPreset: (id: string) => void;
  upsertAccessoryLayer: (l: AccessoryLayer) => void; removeAccessoryLayer: (id: string) => void;
  accessoryCategory: AccessoryCategory; setAccessoryCategory: (c: AccessoryCategory) => void;
  /* ÇEKMECE KASALARI (DrawerService): kütüphane (IndexedDB `settings`) + açık atölye. Atölyede sahne yalnız kasanın geçici gövdesini taşır;
     asıl sahne DrawerService'te bekler, atölye kapanınca geri gelir. */
  drawerBoxes: DrawerBox[]; setDrawerBoxes: (list: DrawerBox[]) => void;
  /** Çizim açılıyor: gövdeler hepsi hazır olunca BİRLİKTE görünür (yerleşiyormuş gibi tek tek belirmez). */ sceneHidden: boolean;
  drawerEdit: DrawerEdit | null; setDrawerEdit: (e: DrawerEdit | null) => void;
  /** Atölyede üzerine gelinen / sahnede vurgulanan yuva (arayüz ↔ sahne ortak). */
  drawerHover: DrawerSlot | null; setDrawerHover: (k: DrawerSlot | null) => void;
  /** Temsili kapak görünsün mü (yalnız görünüm: kapak yerinde durur, tabanın kanalı vb. etkilenmez). */
  drawerDoorShown: boolean; setDrawerDoorShown: (v: boolean) => void;
  /** Seçili çekmece parçasında vurgulanan kenar (kenar tablosunda üzerine gelinen / seçili satır: kenar rolü) — atölye sahnesinde yanar. */
  drawerEdgeMark: string | null; setDrawerEdgeMark: (k: string | null) => void;
  /** Çekmece arayüzündeki sahne yuvasının yeri (tuval oraya oturur) · ana ekranda kalan donmuş sahne resmi. */
  drawerStage: DrawerStage | null; setDrawerStage: (r: DrawerStage | null) => void;
  drawerBackdrop: DrawerBackdrop | null;
  /* ÇEKMECE RAYLARI (kütüphane, IndexedDB `settings`) · dolaba yerleşmiş çekmeceler · yerleştirme akışı (kapak kartı: çekmece kapağının üstündeki rozet). */
  drawerRails: DrawerRail[]; setDrawerRails: (list: DrawerRail[]) => void;
  /** Ray düzenleyici açık (içinde kendi 3B sahnesi var): sabit şerit genişler. */
  railEditOpen: boolean; setRailEditOpen: (v: boolean) => void;
  drawerUnits: DrawerUnit[]; setDrawerUnits: (list: DrawerUnit[]) => void;
  drawerFit: DrawerFit | null; setDrawerFit: (f: DrawerFit | null) => void; patchDrawerFit: (p: Partial<DrawerFit>) => void;
  /** Yerleştirmede vurgulanan ölçü ('frontBottom' | 'boxHeight'): kapak kartındaki hücre ↔ yan görünüşteki ölçü ortak yanar. */
  drawerFitHint: string | null; setDrawerFitHint: (k: string | null) => void;
  /** Örnek ray + kasa kütüphaneye ekleniyor (ilk çekmece atamasında, kütüphane boşsa): kasa kısa süre ayrı bir dünyada kurulur. */
  drawerSampleBusy: boolean;
  /* MENTEŞELER (HardwareService): kütüphane (IndexedDB `settings`: menteşeler + setler) · kapak kartının yanındaki menteşe paneli. */
  hinges: Hinge[]; setHinges: (list: Hinge[]) => void;
  hingeSets: HingeSet[]; setHingeSets: (list: HingeSet[]) => void;
  hingeFit: HingeFit | null; setHingeFit: (f: HingeFit | null) => void;
  /* KALKAR KAPAK MEKANİZMALARI: kütüphane (IndexedDB `settings`) · kapak kartının yanındaki panel. */
  lifts: Lift[]; setLifts: (list: Lift[]) => void;
  liftFit: LiftFit | null; setLiftFit: (f: LiftFit | null) => void;
  /* ASKI APARATLARI: kütüphane (IndexedDB `settings`) · arkalık kartının yanındaki panel. */
  hangers: Hanger[]; setHangers: (list: Hanger[]) => void;
  handles: Handle[]; handlePlaces: HandlePlace[]; setHandles: (list: Handle[]) => void; setHandlePlaces: (list: HandlePlace[]) => void;
  /** ELDEKİ KULP ("Handles" sekmesi, tıklamalı kapsam): sahnede tıklanan kapağa (`fronts`) ya da modülün bütün önlerine (`module`) takılır;
   *  `id` null = modeli kaldır. null = elde kulp yok. */
  handlePaint: { id: string | null; scope: 'fronts' | 'module' } | null; setHandlePaint: (v: { id: string | null; scope: 'fronts' | 'module' } | null) => void;
  hangerFit: HangerFit | null; setHangerFit: (f: HangerFit | null) => void;
  /* PANEL TİPLERİ + BAĞLAYICILAR (ConnectorService): kütüphane kaydı (IndexedDB), burada canlı kopya. */
  connectors: Connector[]; upsertConnector: (c: Connector) => void; removeConnector: (id: string) => void; setConnectors: (list: Connector[]) => void;
  connectorLayouts: ConnectorLayoutSet[]; setConnectorLayouts: (list: ConnectorLayoutSet[]) => void;
  panelTypeConfig: PanelTypeConfig; setPanelTypeConfig: (c: PanelTypeConfig) => void;
  /** KENAR BANDI kuralları (kütüphane kaydı; ConnectorService › 8). */
  edgeBandConfig: EdgeBandConfig; setEdgeBandConfig: (c: EdgeBandConfig) => void;
  /** Yerleştirme şeridinde seçilen panel tipi (null = otomatik / yüzey varsayılanı); her mod açılışında sıfırlanır. */
  placementPanelType: PanelTypeId | null; setPlacementPanelType: (t: PanelTypeId | null) => void;
  /** KATMANLAR (katman yöneticisi = accessoryLayers): nesneye elle verilen katman. Anahtar `vf:<id>` (panel) ya da `grp:<id>` (raf / dikme / kapak /
   *  arkalık grubu — üyeler grubun katmanını alır). Yoksa panel rolüne göre: kapak / çekmece → Door, diğerleri → Body. */
  objectLayers: Record<string, string>; setObjectLayer: (key: string, layerId: string | null) => void;
  /** Yeni yerleşen panellerin katmanı (null = rolüne göre otomatik). */
  placementLayerId: string | null; setPlacementLayerId: (id: string | null) => void;
  /** Yerleştirilecek panelin / raf-dikme grubunun BAĞLAYICISI (grup başına; şeritte seçilir, yoksa gövdenin / varsayılan). */
  placementConnectorSets: Partial<Record<ConnectorGroup, string | null>>; setPlacementConnectorSet: (g: ConnectorGroup, id: string | null | undefined) => void;
  /** Arkalık seçmede tip: 'outer' = arkadan çakma, 'inner' = kanallı. */
  backPickPlacement: BackPlacement; setBackPickPlacement: (p: BackPlacement) => void;

  /** HIZLI GÖVDE modu: köşe birleşimleri + taban (düz/ayaklı/bazalı) + arkalık tek seferde yerleştirilir. */
  quickBodyMode: boolean; setQuickBodyMode: (b: boolean) => void;
  /** Panel bölme / birleştirme / bükme aracı (Assembly rayı › Split · Union · Bend; sahnede PanelSplitLayer). */
  /** JOIN: Assembly açıkken sahnedeki köşe düğmeleri (ModuleTools.CornerSwapLayer). Her açılışta açık gelir. */
  joinMode: boolean; setJoinMode: (b: boolean) => void;
  splitTool: 'split' | 'union' | 'bend' | null; setSplitTool: (t: 'split' | 'union' | 'bend' | null) => void;
  /** Araç açılırken Panel kipinde seçili olan panel satırı (`vf-…`): araç seçimi temizler, Bend o panelle açılır (1. adımı yapılmış sayar). */
  splitSeed: string | null;
  quickBodyConfig: QuickBodyConfig; setQuickBodyConfig: (patch: Partial<QuickBodyConfig>) => void;
  quickBodyBusy: boolean; setQuickBodyBusy: (b: boolean) => void;
  /** Motor uzun bir üretimde: ekran kilitli, bekleme penceresi açık (PanelEngine iş takibi yazar, Ui.BusyOverlay çizer). */
  engineBusy: EngineBusy | null;

  raycastMode: boolean; setRaycastMode: (b: boolean) => void;
  /** Yüz yakalamada önizlenen (henüz yerleşmemiş) VF — şeritteki ✓ bununla onaylar. */
  raycastPendingVf: VirtualFace | null; setRaycastPendingVf: (v: VirtualFace | null) => void;
  /** Yerleştirme şeridindeki ad (boşsa varsayılan); her mod açılışında sıfırlanır. */
  placementName: string; setPlacementName: (s: string) => void;

  faceExtrudeMode: boolean; setFaceExtrudeMode: (b: boolean) => void;
  faceExtrudeTargetPanelId: string | null; setFaceExtrudeTargetPanelId: (id: string | null) => void;
  faceExtrudeSelectedFace: number | null; setFaceExtrudeSelectedFace: (i: number | null) => void;
  faceExtrudeClickPoint: Vec3 | null; setFaceExtrudeClickPoint: (p: Vec3 | null) => void;
  /** 'fixed' = sabit ölçü, 'dyn' = delta, 'ref' = referans yüze bağlı. */
  faceExtrudeValueMode: FaceExtrudeValueMode; setFaceExtrudeValueMode: (m: FaceExtrudeValueMode) => void;
  faceExtrudeRefCandidate: RefFacePick | null; setFaceExtrudeRefCandidate: (v: RefFacePick | null) => void;
  /** Extrude modu panel yerine raf/dikme grubunun HACMİNİ hedefler. */
  faceExtrudeCavityGroupId: string | null; setFaceExtrudeCavityGroupId: (id: string | null) => void;
  faceExtrudeCavityFaceNormal: Vec3 | null; setFaceExtrudeCavityFaceNormal: (n: Vec3 | null) => void;
  /** Baza seti hacim düzenleme (Volume): hedef set — panel / grup hedefiyle karşılıklı dışlayıcı. */
  faceExtrudePlinthId: string | null; setFaceExtrudePlinthId: (id: string | null) => void;
  /** REFERANS SEÇİMİ (extrude · hacim · döndürme): önce panel / gövde tıklanır → o YALNIZ bırakılır (`refIsolateId`) → yüzü seçilir. Taşımada
   *  yalnız bırakma hedef panelden türetilir (hedef panel seçili, köşe henüz değil). `refPickNote`: üzerine gelinen yüzün durum çubuğu notu. */
  refIsolateId: string | null; setRefIsolateId: (id: string | null) => void;
  refPickNote: string | null; setRefPickNote: (t: string | null) => void;

  panelMoveMode: boolean; setPanelMoveMode: (b: boolean) => void;
  panelMoveTargetPanelId: string | null; setPanelMoveTargetPanelId: (id: string | null) => void;
  panelMoveAxis: AxisDir | null; setPanelMoveAxis: (a: AxisDir | null) => void;
  panelMoveValueMode: 'dyn' | 'fixed' | 'ref'; setPanelMoveValueMode: (m: 'dyn' | 'fixed' | 'ref') => void;
  panelMoveRefSourceVertex: Vec3 | null; setPanelMoveRefSourceVertex: (v: Vec3 | null) => void;
  panelMoveRefTargetPanelId: string | null; setPanelMoveRefTargetPanelId: (id: string | null) => void;
  panelMoveRefTargetVertex: Vec3 | null; setPanelMoveRefTargetVertex: (v: Vec3 | null) => void;

  panelRotateMode: boolean; setPanelRotateMode: (b: boolean) => void;
  panelRotateTargetPanelId: string | null; setPanelRotateTargetPanelId: (id: string | null) => void;
  panelRotatePivot: Vec3 | null; setPanelRotatePivot: (p: Vec3 | null) => void;
  panelRotateAxis: 'x' | 'y' | 'z' | null; setPanelRotateAxis: (a: 'x' | 'y' | 'z' | null) => void;
  /** null = mod HENÜZ seçilmedi (sahnede nokta/halka yok). 'ref': pivot → nişan → eksen → referans yüz → sağ tık. */
  panelRotateValueMode: 'dyn' | 'ref' | null; setPanelRotateValueMode: (m: 'dyn' | 'ref' | null) => void;
  /** Dönen panelin referansa NİŞAN alan kendi noktası. */
  panelRotateRefArmVertex: Vec3 | null; setPanelRotateRefArmVertex: (v: Vec3 | null) => void;
  /** Referans YÜZ (nokta değil): nişan bu yüzün düzlemine değene kadar döner. */
  panelRotateRefFace: RefFacePick | null; setPanelRotateRefFace: (f: RefFacePick | null) => void;

  virtualFaces: VirtualFace[];
  addVirtualFace: (v: VirtualFace) => void;
  updateVirtualFace: (id: string, u: Partial<VirtualFace>) => void;
  deleteVirtualFace: (id: string) => void;
  /** Sıra = basan/basılan önceliği; değişince paneller yeniden üretilir. */
  reorderVirtualFaceGroup: (shapeId: string, fromIds: string[], toGroupFirstId: string | null) => void;
  /** Gövdenin VF sırasını bütünüyle yazar (`ids` = bütün VF'leri). Üretimi çağıran ister. */
  setVirtualFaceOrder: (shapeId: string, ids: string[]) => void;
}

export const shapeById = (id: string | null | undefined, shapes: Shape[] = useAppStore.getState().shapes): Shape | undefined =>
  id ? shapes.find(s => s.id === id) : undefined;
/** MODÜLÜN YERLEŞİM TİPİ: gövdenin
 *  `parameters.placement` alanı. Katalogdan yerleştirirken alt dolap zemine oturur, üst dolap askı yüksekliğine çıkar (CatalogService). */
export type Placement = 'base' | 'wall';
export const PLACEMENTS: Array<{ k: Placement; label: string; short: string; title: string }> = [
  { k: 'base', label: 'Base cabinet', short: 'Base', title: 'Stands on the floor' },
  { k: 'wall', label: 'Wall cabinet', short: 'Wall', title: 'Hangs on the wall, at the mounting height' },
];
export const placementOf = (s: { parameters?: Record<string, unknown> } | null | undefined): Placement => (s?.parameters?.placement === 'wall' ? 'wall' : 'base');
/** Yalnız kayıt: geometri değişmez, yeniden üretim yok. */
export function setBodyPlacement(shapeId: string, p: Placement): void {
  const st = useAppStore.getState(), cur = shapeById(shapeId, st.shapes);
  if (cur && placementOf(cur) !== p) st.updateShape(shapeId, { parameters: { ...cur.parameters, placement: p } });
}
// Yeni anahtar: eski 'yago.showOutlines' kaydı "hep açık" varsayılanından kalmaydı — otomatik kapalıya o kayıtla başlanmaz.
const OUTLINE_PREF_KEY = 'yago.bodyOutline';
function readOutlinePref(): boolean {
  try { return localStorage.getItem(OUTLINE_PREF_KEY) === '1'; } catch { return false; }
}
function writeOutlinePref(b: boolean): void {
  try { localStorage.setItem(OUTLINE_PREF_KEY, b ? '1' : '0'); } catch { /* depolama yok: yalnız oturum içi */ }
}
const FOCUS_PREF_KEY = 'yago.focusBlur';
function readFocusPref(): boolean { try { return localStorage.getItem(FOCUS_PREF_KEY) !== '0'; } catch { return true; } }
const FOCUS_LEVEL_KEY = 'yago.focusLevel', FOCUS_LEVEL_DEFAULT = 55;
function readFocusLevel(): number { try { const v = Math.round(Number(localStorage.getItem(FOCUS_LEVEL_KEY))); return v >= 1 && v <= 100 ? v : FOCUS_LEVEL_DEFAULT; } catch { return FOCUS_LEVEL_DEFAULT; } }
/** Odaktaki modülün dışı şu an flu mu. Katalogdan açılan geçici modül sahnenin parçası değildir: onda hep flu. */
export const focusBlurred = (s: { focusId: string | null; focusBlur: boolean; tempBodyId: string | null; drawerEdit: unknown }): boolean =>
  !!s.focusId && !s.drawerEdit && (s.focusBlur || !!s.tempBodyId);
/** Odaktaki modül sahnede tek başına mı (izole). */
export const focusSoloed = (s: { focusId: string | null; focusSolo: boolean; tempBodyId: string | null; drawerEdit: unknown }): boolean =>
  !!s.focusId && !s.drawerEdit && s.focusSolo && !s.tempBodyId;

export const childPanelsOf = (parentId: string, shapes: Shape[] = useAppStore.getState().shapes): Shape[] =>
  shapes.filter(s => s.type === 'panel' && s.parameters?.parentShapeId === parentId);
/** Modülün sahnedeki şekilleri: gövde, panelleri, yerleşmiş çekmece kasaları ve onların panelleri (sahnede her biri `shape-<id>` grubu). */
export function moduleIds(bodyId: string, shapes: Shape[] = useAppStore.getState().shapes): Set<string> {
  const hosts = new Set([bodyId, ...shapes.filter(s => s.parameters?.drawerHost === bodyId).map(s => s.id)]);
  return new Set([...hosts, ...shapes.filter(s => s.type === 'panel' && hosts.has(String(s.parameters?.parentShapeId ?? ''))).map(s => s.id)]);
}
/** Sahne nesnesi odakta tıklanabilir mi: odak yoksa hepsi, varsa yalnız odaktaki modülün parçaları (flu arka plan değil). */
export function inFocus(o: { name: string; parent: unknown }): boolean {
  const id = useAppStore.getState().focusId; if (!id) return true;
  const own = moduleIds(id);
  for (let x: { name: string; parent: unknown } | null = o; x; x = x.parent as typeof x) if (x.name.startsWith('shape-')) return own.has(x.name.slice(6));
  return false;
}
/** Odaktan çık (Esc · boşluğa çift tık): Modül kipine dönülür, modül seçili kalır. Katalogdan düzenlenen (geçici) modülde odak bırakılmaz, yalnız
 *  seçili parça bırakılır — çıkış paneldeki Save / Cancel ile. Döner: odak var mıydı. */
export function leaveFocus(): boolean {
  const st = useAppStore.getState();
  if (!st.focusId) return false;
  if (st.tempBodyId) useAppStore.setState({ ...NO_GROUP_SEL, selectedPanelRowParentId: null }); else st.setPanelSelectMode(false);
  return true;
}
export const panelOfVf = (vfId: string | undefined, shapes: Shape[] = useAppStore.getState().shapes): Shape | undefined =>
  vfId ? shapes.find(s => s.type === 'panel' && s.parameters?.virtualFaceId === vfId) : undefined;
/** Seçili liste satırı bir panelse VF kimliği (`vf-<id>`), değilse null. */
export const rowVfId = (row: number | string | null) => (typeof row === 'string' && row.startsWith('vf-') ? row.slice(3) : null);
export const vfOfPanel = (panel: Shape | undefined, vfs: VirtualFace[] = useAppStore.getState().virtualFaces): VirtualFace | undefined =>
  vfs.find(f => f.id === (panel?.parameters as any)?.virtualFaceId);
/** Bekleme penceresinin durumu. İlerleme SÜREYE göre: `frac` = biten adımların tahmini süresi / toplam tahmin; `fracTo` = şimdiki adım
 *  bitince varılacak oran, `stepMs` = o adımın tahmini süresi (çubuk bu sürede `fracTo`'ya kayar — ana iş parçacığı doluyken de akar). */
export interface EngineBusy {
  title: string; detail: string; frac: number; fracTo: number; stepMs: number; step: number; steps: number;
  /** İşin başladığı an (Date.now) ve kalan süre tahmini (ms; bilinmiyorsa null). */
  startedAt: number; etaMs: number | null;
  /** Şu an üretilen gövdeler: ilerleme dolabın ÜSTÜNDE de görünür (Scene.BuildBars). */
  bodies?: string[];
}
/** Motor oturumu sürüyor mu (tepkisiz bayrak — her karede okunur; zincirleme üretimleri kapsar). */
export const engineLoad = { active: false };
/** Panel giriş animasyonu ↔ motor (tepkisiz, her karede okunur). HESAP ÖNCE, ANİMASYON SONRA: animasyon motorun ana iş parçacığındaki işi bitince başlar, oynarken sahneye hiçbir ağır yazım girmez → kare düşmez.
 *  Bağlayıcı / kanal kesimleri animasyon SÜRERKEN kesim işçisinde yapılır; sonuçları animasyonlar bitince tek yazımla yerine konur.
 *  `ready`   — motorun son geçişte ürettiği paneller (animasyon panelin SON geometrisini bekler).
 *  `busy`    — motorun ana iş parçacığındaki işi sürüyor (açık oturum dahil).
 *  `playing` / `waiting` — süren / başlamayı bekleyen animasyon sayısı. */
export const entryGate = { ready: new Set<string>(), busy: false, playing: 0, waiting: 0 };
/** Sahne DURGUN mu: motor işi yok, giriş animasyonu yok. Durulunca `onSceneRest` dinleyicileri çağrılır (delik yazımı, bağlayıcı modelleri). */
export const sceneAtRest = (): boolean => !entryGate.busy && !entryGate.playing && !entryGate.waiting;
const _restSubs = new Set<() => void>();
export const onSceneRest = (fn: () => void): (() => void) => { _restSubs.add(fn); return () => { _restSubs.delete(fn); }; };
/** Motorun kuyruğu boşaldı (oturum açık, animasyonlar sürüyor olabilir) ya da ana iş parçacığındaki işi bitti: gövdelerin birleşimleri kesin →
 *  bağlayıcı modelleri okunur, panelin giriş animasyonuyla birlikte gelir (Scene.ConnectorParts). */
const _idleSubs = new Set<() => void>();
export const onEngineIdle = (fn: () => void): (() => void) => { _idleSubs.add(fn); return () => { _idleSubs.delete(fn); }; };
export function engineIdleNotify(): void { for (const fn of [..._idleSubs]) fn(); }
let _restT: ReturnType<typeof setTimeout> | 0 = 0;
/** Durgunluğu etkileyen bir şey değişti: çağıranın işi (kare, motor adımı) bittikten sonra bakılır. */
export function sceneRestCheck(ms = 0): void {
  if (_restT) return;
  _restT = setTimeout(() => { _restT = 0; if (sceneAtRest()) for (const fn of [..._restSubs]) fn(); }, ms);
}
/** SAHNE DEĞİŞİMİ (çekmece atölyesi): `muted` iken panel kümesi değişimi yeniden üretim İSTEMEZ (asıl sahne olduğu gibi geri konur);
 *  `still` = geri konan paneller — giriş animasyonu oynamaz (yeni doğmadılar). */
/* ───── KARE SÜRÜCÜSÜ (Ui.FrameDriver) ─────
   Tuvaller sürekli (saniyede 60 kez) çizilmez: `frameloop="demand"` — yalnız bir şey değişince
   (fare / klavye / tekerlek, store değişimi, React güncellemesi, kamera) ve değişimden sonra kısa bir kuyrukta çizilir. Sürekli kare isteyen
   canlı animasyonlar (nabız, ok salınımı, yankı) `useLiveFrames` ile kayıt olur; panel giriş animasyonu `entryGate` sayaçlarıyla. */
/** Son karelerin zaman damgaları (ms, halka) — Ui.FpsMeter okur. */
export const frameStats = {
  t: new Float64Array(240), i: 0, dpr: 1, geo: 0, tex: 0,
  /** art arda çizilen karelerin aralığı (ms, yumuşatılmış; motor çalışmıyorken ölçülür) */ ema: 16,
  /** aynı ölçü, yalnız panel giriş animasyonu oynarken · ondan çıkan karar (bkz. slowDevice) */ anim: 16, slow: false,
};
/** YAVAŞ CİHAZ (tablet, zayıf ekran kartı): paneller yerine otururken kareler 38 ms'den (≈ 26 kare/sn) uzun sürüyor (22 ms'nin altına inince
 *  kalkar). Ölçüyle anlaşılır, cihazın adına bakılmaz; hızlı cihazda hiçbir şeyi değiştirmez. Yavaş cihazda giriş animasyonu kısa oynar
 *  (Scene.entryPace) ve oynarken gölge haritası yenilenmez (Ui.FrameDriver). Ayrıca her cihazda: animasyon saati gerçek süreyi izler
 *  (Scene.entryClockStep), hareket öğrenilmiş çözünürlükle çizilir (Ui.FrameDriver), motor kareler arasında karenin maliyetine göre çalışır
 *  (PanelEngine.paintGap). */
export const slowDevice = (): boolean => frameStats.slow;
/** Tuval başına canlı animasyon sayısı (anahtar: o tuvalin çizicisi). */
export const liveFrames = new WeakMap<object, number>();
/** Kare sürücülerinin "kısa süre çiz" çağrıları (tuval başına bir). */
export const frameKicks = new Set<(ms: number) => void>();
/** Sahneyi kısa bir süre (varsayılan ~1 sn) sürekli çizdirir: store dışı, kendiliğinden ilerleyen değişimler için (doku yüklendi, kamera uçuşu…). */
export function kickFrames(ms = 900): void { for (const k of frameKicks) k(ms); }
/** ÜRETİM SIRASINDA KAMERA (Scene kurar, PanelEngine çağırır): motor çalışırken giriş kilitlidir (araçlar sahneyi değiştirmesin) ama bakış
 *  serbesttir — sürükleme döndürür, tekerlek / iki parmak yakınlaştırır. Depoya dokunmaz. `dx`, `dy` piksel; `zoom` > 0 yaklaşır. */
export const camNav: { orbit: ((dx: number, dy: number) => void) | null; zoom: ((dir: number) => void) | null; canvas: HTMLElement | null } = { orbit: null, zoom: null, canvas: null };
/** Ana tuvalin o anki görüntüsü (Ui.FrameDriver kurar): çizim tamponu korunmadığından (preserveDrawingBuffer: false) önce bir kez çizilir. */
export const canvasSnapshot: { fn: ((type: string, quality?: number) => string) | null } = { fn: null };
/** Render kipinin konturuna giren GERÇEK kenar çizgisi (Line2 `userData`; RenderMode.syncEdgeLines): panel kenarı, duvar hattı. */
export const RT_EDGE = { rtEdge: true } as const;
/** `quiet` > 0: o sırada doğan paneller giriş animasyonu OYNAMAZ, yerinde belirir (kertik: kolon / kiriş taşınırken paneller akıcı güncellensin). */
export const sceneSwap = { muted: false, still: new Set<string>(), quiet: 0 };
/** Çizimden çizime geçerken boşaltılacak önbellekler (OCC katıları, ağlar): modüller kendininkini ekler, ProjectFile.wipeScene boşaltır. */
export const sceneCaches = new Set<{ clear: () => void }>();

/* ───── KENAR ÇUBUĞU GEZİNTİSİ ─────
   İçeriğin üstündeki tek şerit (Ui.ContextBar): Sekme › seviye › seviye. Bileşenler seviyelerini `Ui.NavLevel` ile bildirir; ‹, Esc ve
   kırıntı tıkı en derin seviyenin `back`ini çağırır. Üç sekme aynı anda bağlı olduğundan seviyeler sekmeye göre süzülür. */
type SidebarTabKey = 'parameters' | 'assembly' | 'accessories';
export type NavEntry = { id: string; tab: SidebarTabKey; depth: number; label: string; back?: () => void };
/* EKRAN ŞERİTLERİ (üst: başlık · menü · araç satırı; alt: durum çubuğu) — Ui.Toolbar / StatusBar / Sidebar, DraftView.
   TELEFON KİPİ: pencere `phoneW`den dar YA DA `phoneH`den
   kısaysa üst şeritler ikiye iner — menü satırı başlıktaki "Menu" düğmesine girer, grup yazıları gizlenir, başlık / araç satırı sığmazsa yana
   kayar (kaydırma çubuğu gizli); durum çubuğu incelir, nesne yakalama şeridinde yalnız ana anahtar kalır. 360 × 640 / 640 × 360'a kadar.
   Ölçüler EKRAN ÖLÇEĞİ uygulanmış pikseldir (main.tsx): küçük ekranda önce her şey küçülür, yine sığmazsa bu kipler devreye girer.
   ARA EN (`tightW`den dar, telefon değil): başlık sadeleşir — firma adı ve arama kutusu, 1000'in altında müşteri de çekilir; düğmeler hep ekranda kalır. */
export const CHROME_H: Readonly<Record<"header" | "menu" | "tool" | "status" | "phHeader" | "phTool" | "phStatus" | "phoneW" | "phoneH" | "tightW" | "touchStatus", number>> = { header: 54, menu: 34, tool: 56, status: 26, phHeader: 46, phTool: 46, phStatus: 24, phoneW: 760, phoneH: 600, tightW: 1280, touchStatus: 36 };
const useWinSize = create<{ w: number; h: number }>(() => (typeof window === 'undefined' ? { w: 1440, h: 900 } : { w: window.innerWidth, h: window.innerHeight }));
if (typeof window !== 'undefined') window.addEventListener('resize', () => useWinSize.setState({ w: window.innerWidth, h: window.innerHeight }));
/** Ekran şeritleri: telefon kipi mi · sahnenin / kenar çubuğunun üst ve alt payı (px) · pencere boyu. */
export function useChrome(): { phone: boolean; top: number; bottom: number; w: number; h: number } {
  const w = useWinSize(s => s.w), h = useWinSize(s => s.h), C = CHROME_H, phone = w < C.phoneW || h < C.phoneH, touch = useTouch(s => s.on);   // parmakla: durum çubuğundaki tuşlara basılabilsin diye çubuk yükselir
  return { phone, w, h, top: phone ? C.phHeader + C.phTool - 2 : C.header + C.menu + C.tool - 2, bottom: touch ? C.touchStatus : phone ? C.phStatus : C.status };
}
/* SOL YUVA: Edit (kenar çubuğu) · Space · Sketch — sol kenardaki dikey sekmelerden açılır, aynı anda biri (DraftView, Space.SideTabs, Ui.Sidebar).
   Paneller ve sekmeler aynı süre ve eğriyle kayar: kenarları birlikte akar, sahne bu kenarı izleyerek daralır (Scene.CameraController).
   Açılışta panelin yazıları / bileşenleri rastgele bir gösteriyle gelir (playPanelEntrance). */
export const PANEL_W = 268;
/** Sol kenardaki dikey sekmelerin eni (Space.SideTabs). */
export const SIDE_TAB_W = 34;
/** Space paneli: solda araç rayı + yanında seçili aracın ayarları — Sketch'ten biraz geniş (iki sütun "ETİKET değer mm" hücresi sığar). */
export const SPACE_W = 360;
/** Materials (malzeme yöneticisi) paneli: kategori başlıkları + 3 sütun malzeme örneği. */
export const MAT_W = 328;
/** Sol yuvadaki Catalog (modül kataloğu) panelinin genişliği — Materials'tan biraz geniş: satırda BEŞ küçük kutucuk. */
export const CAT_W = 372;
/** Sol yuvadaki Handles (kulp kataloğu) paneli. */
export const HDL_W = 372;
/** Sol yuvadaki Door forms (kapak formu kataloğu / atölyesi) paneli. */
export const FRM_W = 372;
/** Soldaki Accessories (sahne aksesuarları kataloğu) panelinin genişliği (px). */
export const ACC_W = 372;
const PANEL_SLIDE_MS = 720;
export const PANEL_SLIDE = `${PANEL_SLIDE_MS}ms cubic-bezier(0.22,1,0.36,1)`;
const leftInsetOf = (sb: number, spaceOpen: boolean, panelOpen: boolean, matOpen = false, catOpen = false, hdlOpen = false, frmOpen = false, accOpen = false) => Math.max(sb, spaceOpen ? SPACE_W : panelOpen ? PANEL_W : matOpen ? MAT_W : catOpen ? CAT_W : hdlOpen ? HDL_W : frmOpen ? FRM_W : accOpen ? ACC_W : 0);
/** Sol yuvanın sahneden aldığı HEDEF genişlik: açık panel (Edit şeridi · Space · Sketch). Sekmeler sahnenin üstünde durur. */
export function useLeftInset(): number {
  const sb = useAppStore(st => st.sidebarInset), space = useDraft(s => s.spaceOpen), sketch = useDraft(s => s.panelOpen), mat = useDraft(s => s.matOpen), cat = useDraft(s => s.catOpen), hdl = useDraft(s => s.hdlOpen), frm = useDraft(s => s.frmOpen), acc = useDraft(s => s.accOpen);
  return leftInsetOf(sb, space, sketch, mat, cat, hdl, frm, acc);
}
export const leftInsetNow = (): number => { const d = useDraft.getState(); return leftInsetOf(useAppStore.getState().sidebarInset, d.spaceOpen, d.panelOpen, d.matOpen, d.catOpen, d.hdlOpen, d.frmOpen, d.accOpen); };
/** Sol yuvanın sahneyi O AN örttüğü genişlik (kayarken ara değer; görünüm kabının soluna göre): kenar çubuğunun sağ kenarı ya da sekmelerin
 *  sol kenarı (sekmeler açık panelin kenarına yapışık kayar — onların solu Space / Sketch'in de kenarıdır). Hiçbiri yoksa null. */
export function leftVisualInset(parentRect: DOMRect): number | null {
  let r = -Infinity;
  document.querySelectorAll('[data-yago-dock]').forEach(el => { r = Math.max(r, el.getBoundingClientRect().right); });
  const tabs = document.querySelector('[data-side-tabs]');
  if (tabs) r = Math.max(r, tabs.getBoundingClientRect().left);
  return r === -Infinity ? null : Math.max(0, Math.min(parentRect.width, r - parentRect.left));
}

/* AÇILIŞ GÖSTERİSİ:
   panel açılınca görünen satırlar / düğmeler toplanır, her açılışta rastgele seçilen bir gösteriyle yerlerine gelir. Web Animations ile —
   React'in stillerine dokunmaz, iz bırakmaz (bekleme süresince başlangıç hâlinde, bitince öğenin kendi hâline döner). Panelin üstünden bir
   ışık süzülür, kenarında accent bir çizgi yanıp söner. "Hareketi azalt" açıksa yapılmaz. */
type Entrance = 'float' | 'cascade' | 'rise' | 'flip' | 'assemble';
const ENTRANCES: Entrance[] = ['float', 'cascade', 'rise', 'flip', 'assemble'];
let lastEntrance: Entrance | null = null;
/** Animasyona girecek öğeler: panelin görünen kısmında, en üstteki "satır boyu" öğeler (≤ 72 px); yatay bir dizi küçük öğeyse (düğme sırası)
 *  tek tek. Büyük kaplar (bölümler) açılıp içine inilir. */
function entranceItems(root: HTMLElement, max: number): HTMLElement[] {
  const rr = root.getBoundingClientRect(), out: HTMLElement[] = [];
  const visit = (el: Element, depth: number) => {
    for (const c of Array.from(el.children)) {
      if (out.length >= max || !(c instanceof HTMLElement) || c.tagName === 'STYLE' || c.hasAttribute('data-entrance-skip')) continue;
      const cs = getComputedStyle(c);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
      if (cs.display === 'contents') { visit(c, depth); continue; }
      const r = c.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.bottom < rr.top + 1 || r.top > rr.bottom - 1) continue;
      const kids = Array.from(c.children).filter(k => k instanceof HTMLElement && k.getBoundingClientRect().width > 1) as HTMLElement[];
      if (r.height > 72 && kids.length && depth < 14) { visit(c, depth + 1); continue; }
      // yatay dizi (düğme / sekme sırası): parçalar tek tek gelsin
      const row = kids.length >= 2 && kids.length <= 9 && kids.every(k => k.getBoundingClientRect().width < r.width * 0.62);
      if (row && r.height <= 72) { for (const k of kids) if (out.length < max) out.push(k); continue; }
      out.push(c);
    }
  };
  visit(root, 0);
  return out;
}
export function rnd(a: number, b: number): number { return a + Math.random() * (b - a); }
/** Panel açılışı: `root` paneli (kayarken de çağrılabilir; konumlar köke göredir). Seçilen gösterinin adını döndürür. */
export function playPanelEntrance(root: HTMLElement | null, opts: { delay?: number; edge?: 'right' | 'left' } = {}): Entrance | null {
  if (!root || typeof window === 'undefined' || !root.animate) return null;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null;
  const pool = ENTRANCES.filter(e => e !== lastEntrance), kind = pool[Math.floor(Math.random() * pool.length)];
  lastEntrance = kind;
  const base = opts.delay ?? 90, rr = root.getBoundingClientRect(), items = entranceItems(root, 90), n = items.length;
  const cx = rr.left + rr.width / 2, cy = rr.top + rr.height / 2;
  items.forEach((el, i) => {
    const r = el.getBoundingClientRect(), own = getComputedStyle(el).transform, tail = own && own !== 'none' ? ` ${own}` : '';
    const dy = r.top - rr.top;
    let from: Keyframe, delay: number, dur: number, easing: string, origin: string | undefined;
    switch (kind) {
      case 'float': {   // havada süzülerek: her öğe başka yönden, başka anda
        from = { opacity: 0, transform: `translate(${rnd(-34, 34)}px,${rnd(14, 46)}px) rotate(${rnd(-7, 7)}deg) scale(${rnd(0.84, 0.94)})${tail}`, filter: 'blur(6px)' };
        delay = base + rnd(0, 460); dur = rnd(820, 1150); easing = 'cubic-bezier(0.16,1,0.3,1)'; break;
      }
      case 'cascade': {   // sırayla dizilerek: soldan, hafif eğik
        from = { opacity: 0, transform: `translateX(-30px) skewX(-8deg)${tail}`, filter: 'blur(2px)' };
        delay = base + i * Math.min(34, 900 / Math.max(1, n)); dur = 620; easing = 'cubic-bezier(0.34,1.45,0.64,1)'; break;
      }
      case 'rise': {   // aşağıdan yükselerek, yukarıdan aşağı dalga
        from = { opacity: 0, transform: `translateY(26px) scale(0.96)${tail}`, filter: 'blur(4px)' };
        delay = base + dy * 0.9 + rnd(0, 40); dur = 760; easing = 'cubic-bezier(0.22,1,0.36,1)'; break;
      }
      case 'flip': {   // kart gibi devrilerek dizilir
        from = { opacity: 0, transform: `perspective(700px) rotateX(-78deg) translateY(-6px)${tail}` };
        delay = base + i * Math.min(30, 850 / Math.max(1, n)); dur = 700; easing = 'cubic-bezier(0.34,1.3,0.64,1)'; origin = '50% 0%'; break;
      }
      default: {   // dağınıktan toplanarak: uzaktan, dönerek gelir; merkeze yakın olan önce
        const ex = r.left + r.width / 2 - cx, ey = r.top + r.height / 2 - cy, d = Math.hypot(ex, ey);
        from = { opacity: 0, transform: `translate(${ex * 0.45 + rnd(-90, 90)}px,${ey * 0.35 + rnd(-70, 70)}px) rotate(${rnd(-18, 18)}deg) scale(0.6)${tail}`, filter: 'blur(8px)' };
        delay = base + d * 0.55 + rnd(0, 160); dur = rnd(900, 1250); easing = 'cubic-bezier(0.2,1.15,0.32,1)';
      }
    }
    const to: Keyframe = { opacity: 1, transform: own && own !== 'none' ? own : 'none', ...(from.filter ? { filter: 'blur(0px)' } : null) };
    if (origin) { from.transformOrigin = origin; to.transformOrigin = origin; }
    el.animate([from, to], { duration: dur, delay, easing, fill: 'backwards' });
  });
  // IŞIK SÜZÜLMESİ + KENAR PARILTISI: kökün üstüne geçici bir katman (bitince kaldırılır).
  const veil = document.createElement('div'), edge = opts.edge ?? 'right';
  veil.setAttribute('aria-hidden', 'true');
  veil.setAttribute('data-entrance-skip', '');
  veil.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:30;border-radius:inherit';
  const sheen = document.createElement('div');
  sheen.style.cssText = 'position:absolute;top:-10%;bottom:-10%;left:0;width:60%;background:linear-gradient(100deg,transparent 0%,rgba(255,253,249,0) 20%,rgba(255,253,249,0.75) 50%,rgba(255,237,213,0.35) 58%,transparent 80%)';
  const glow = document.createElement('div');
  glow.style.cssText = `position:absolute;top:0;bottom:0;${edge}:0;width:2px;background:linear-gradient(180deg,transparent,#f97316 30%,#ea580c 50%,#f97316 70%,transparent);box-shadow:0 0 14px 2px rgba(249,115,22,0.45)`;
  veil.append(sheen, glow);
  root.appendChild(veil);
  sheen.animate([{ transform: 'translateX(-120%) skewX(-12deg)' }, { transform: 'translateX(260%) skewX(-12deg)' }],
    { duration: 1300, delay: base + 120, easing: 'cubic-bezier(0.45,0,0.2,1)', fill: 'both' });
  glow.animate([{ opacity: 0, transform: 'scaleY(0.2)' }, { opacity: 1, transform: 'scaleY(1)', offset: 0.35 }, { opacity: 0, transform: 'scaleY(1)' }],
    { duration: 1400, delay: base, easing: 'ease-out', fill: 'both' });
  window.setTimeout(() => veil.remove(), base + 1600);
  return kind;
}

/** `slim` = Assembly yalnız PARÇA LİSTESİNİ gösteriyor (açık kart / araç / sihirbaz yok): küçük ekranda kenar çubuğu daralır (Ui.Sidebar). */
export function useFaceRolePicking(): boolean { const on = useAppStore(s => s.showFaceRoles && !!s.selectedShapeId), nav = useSidebarNav(n => n.visible && n.tab === 'parameters'); return on && nav; }
export const useSidebarNav = create<{ levels: NavEntry[]; tab: SidebarTabKey; visible: boolean; slim: boolean }>(() => ({ levels: [], tab: 'assembly', visible: false, slim: false }));
export const navLevelsOf = (s: { levels: NavEntry[]; tab: SidebarTabKey }): NavEntry[] =>
  s.levels.filter(l => l.tab === s.tab).sort((a, b) => a.depth - b.depth);
/** Esc'i o an kendi "iptal"i olarak kullanan düzenleyiciler (delik kipi, çizim alanı …): küme doluyken Esc gezinmez, çubuğu kapatmaz. */
export const escapeOwners = new Set<string>();
/** Bir üst seviyeye dön (Esc / ‹). Çubuk kapalıysa, Esc bir düzenleyicideyse ya da geri dönülecek seviye yoksa false. */
export function sidebarNavBack(): boolean {
  const s = useSidebarNav.getState();
  if (!s.visible || escapeOwners.size) return false;
  const last = navLevelsOf(s).filter(l => l.back).pop();
  if (!last?.back) return false;
  last.back();
  return true;
}
/* Motor modülü ilk çağrıda yüklenir, sonra saklanır: geliştirme sunucusunda (StackBlitz) her `import()` yüklü modül için bile ayrı bir GÖREV bekler
   (çizim / kare sırasının arkasında ölçülen 100–200 ms) → yeni panel sahneye girdikten sonra motor geç başlıyor, panelin giriş animasyonu motoru
   beklemeden (yer tutucu geometriyle) oynamaya başlıyordu. Saklı modülle üretim aynı görevin sonunda (mikro görev) başlar. */
let _engine: typeof import('./PanelEngine') | null = null;
/** Motoru tembel yükleyip gövdenin panellerini yeniden üretir (tek rebuild giriş noktası). `connectorsOnly` = yalnız bağlayıcı kesicisi
 *  değişen paneller yeniden üretilir (kural / bağlayıcı / tip değişimi); hiçbiri değişmediyse iş yapılmaz. */
export const requestRebuild = (parentId: string, opts?: { changedPanelId?: string; orderChanged?: boolean; connectorsOnly?: boolean }): Promise<void> =>
  (_engine ? Promise.resolve(_engine) : import('./PanelEngine').then(m => (_engine = m))).then(({ rebuildPanelsForParent }) => rebuildPanelsForParent(parentId, opts));

type Xform = Pick<Shape, 'position' | 'rotation' | 'scale'>;
/** Dönüşüm farkı: konum/dönüş eklenir, ölçek çarpılır (grup üyeleri ve sürüklenen gövdenin panelleri). */
export type XformDelta = { pd: number[]; rd: number[]; sd: number[] };
export const applyXformDelta = (b: Xform, d: XformDelta): Xform => ({
  position: [b.position[0] + d.pd[0], b.position[1] + d.pd[1], b.position[2] + d.pd[2]],
  rotation: [b.rotation[0] + d.rd[0], b.rotation[1] + d.rd[1], b.rotation[2] + d.rd[2]],
  scale: [b.scale[0] * d.sd[0], b.scale[1] * d.sd[1], b.scale[2] * d.sd[2]],
});
/** Dolabın arkasına yerleşmiş ÇEKMECE KASALARI (ayrı gövdeler) ve panelleri: dolap taşınınca / döndürülünce aynı anda onunla gider. */
export function hostedDrawerShapeIds(state: { drawerUnits: DrawerUnit[]; shapes: Shape[] }, hostId: string): Set<string> {
  const bodies = new Set(state.drawerUnits.filter(u => u.shapeId === hostId && u.bodyId).map(u => u.bodyId as string));
  const out = new Set<string>();
  if (!bodies.size) return out;
  for (const s of state.shapes) if (bodies.has(s.id) || (s.type === 'panel' && bodies.has(String(s.parameters?.parentShapeId ?? '')))) out.add(s.id);
  return out;
}
const _xfM = (x: Pick<Xform, 'position' | 'rotation'>) => new THREE.Matrix4().compose(new THREE.Vector3(...x.position),
  new THREE.Quaternion().setFromEuler(new THREE.Euler(x.rotation[0], x.rotation[1], x.rotation[2], 'XYZ')), new THREE.Vector3(1, 1, 1));
/** KATI CİSİM GİBİ TAŞI: dolabın `from` → `to` hareketi (yer + dönüş) bir şeklin yerine / dönüşüne uygulanır — dolapla birlikte dönen kasa
 *  dolabın ekseni etrafında döner (yalnız açısı eklenmez). Ölçek dokunulmaz. */
export function rigidXformMap(from: Pick<Xform, 'position' | 'rotation'>, to: Pick<Xform, 'position' | 'rotation'>): (x: Xform) => Pick<Xform, 'position' | 'rotation'> {
  const D = _xfM(to).multiply(_xfM(from).invert()), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), e = new THREE.Euler();
  const z = (n: number) => (Math.abs(n) < 1e-9 ? 0 : n);
  return x => {
    D.clone().multiply(_xfM(x)).decompose(p, q, sc);
    e.setFromQuaternion(q, 'XYZ');
    return { position: [z(p.x), z(p.y), z(p.z)], rotation: [z(e.x), z(e.y), z(e.z)] };
  };
}
const patchById = <T extends { id: string }>(list: T[], id: string, u: Partial<T>): T[] => list.map(x => (x.id === id ? { ...x, ...u } : x));
/** Seçme/yerleştirme modları karşılıklı dışlayıcı: biri açılınca diğerleri adaylarıyla birlikte kapanır. */
const pickModesOff = () => ({
  raycastMode: false, raycastPendingVf: null, placementName: '', placementPanelType: null, placementConnectorSets: {}, quickBodyMode: false,
  volumePickMode: null, volumePickGroupId: null, volumePickCandidates: [], volumePickIndex: 0, volumePickAdjustable: false, volumePickBay: false, bayDraft: null,
  doorPickMode: false, doorPickCandidates: [], doorPickIndex: 0,
  backPickMode: false, backPickCandidates: [], backPickIndex: 0,
  plinthPickMode: false, plinthPickCandidates: [], plinthPickIndex: 0,
  drawerFit: null, hingeFit: null, liftFit: null, hangerFit: null, splitTool: null,
});
/** Kimliğe göre ekle / değiştir (sıra korunur, yeni öğe sona). */
const upsertById = <T extends { id: string }>(list: T[], item: T): T[] =>
  list.some(x => x.id === item.id) ? list.map(x => (x.id === item.id ? item : x)) : [...list, item];
/** Panel satırı / raf / kapak / arkalık seçimi karşılıklı dışlayıcı. */
const NO_GROUP_SEL = { selectedPanelRow: null, selectedPanelGroupId: null, selectedDoorGroupId: null, selectedBackGroupId: null, panelPick: null, panelPickHover: null };

/** PANEL GÖVDESİNDEN AYRILMAZ. Panel geometrisi gövde-yereldir: dönüşümü her zaman gövdesininkidir (sahne zaten gövdeninkiyle çizer; motor, menteşe,
 *  ray, bağlayıcı hesapları iki konumun FARKINI okur). Kural burada, depoya her yazımda uygulanır — yazanın elindeki konum eski olabilir: üretim
 *  sürerken dolap taşınınca motor başladığı andaki yeri geri yazıyordu, panel hesapta küpten kopuyor ve yanlış ölçüyle kuruluyordu. */
const sameV = (a: Vec3, b: Vec3) => a === b || (a[0] === b[0] && a[1] === b[1] && a[2] === b[2]);
function panelsOnBody(shapes: Shape[]): Shape[] {
  const bodies = new Map<string, Shape>();
  for (const s of shapes) if (s.type !== 'panel') bodies.set(s.id, s);
  let moved = false;
  const out = shapes.map((s): Shape => {
    const b = s.type === 'panel' ? bodies.get(String(s.parameters?.parentShapeId ?? '')) : undefined;
    if (!b || (sameV(s.position, b.position) && sameV(s.rotation, b.rotation) && sameV(s.scale, b.scale))) return s;
    moved = true;
    return { ...s, position: [...b.position] as Vec3, rotation: [...b.rotation] as Vec3, scale: [...b.scale] as Vec3 };
  });
  return moved ? out : shapes;
}
const followBody = (init: StateCreator<AppState>): StateCreator<AppState> => (set, get, api) => {
  const put = (part: Partial<AppState> | AppState | ((s: AppState) => Partial<AppState> | AppState)) => set(s => {
    const next = typeof part === 'function' ? part(s) : part;
    return next.shapes && next.shapes !== s.shapes ? { ...next, shapes: panelsOnBody(next.shapes) } : next;
  });
  api.setState = put as typeof api.setState;
  return init(put as typeof set, get, api);
};

const appApi = createStore<AppState>(followBody((set, get) => ({
  shapes: [],
  addShape: (shape) => set((s) => ({ shapes: [...s.shapes, shape] })),

  // Gruplu şekilde konum/dönüş/ölçek değişimi grubun diğer üyelerine aynen uygulanır.
  updateShape: (id, updates) => set((state) => {
    const sh = shapeById(id, state.shapes);
    if (!sh) return {};
    const moved = 'position' in updates || 'rotation' in updates || 'scale' in updates;
    // Gövdenin panelleri gövdeyle aynı dönüşümü taşır (geometrileri gövde-yerel) — parametreden döndürmede de.
    const bodyXf = moved && sh.type !== 'panel' ? {
      ...(updates.position ? { position: [...updates.position] as Vec3 } : {}),
      ...(updates.rotation ? { rotation: [...updates.rotation] as Vec3 } : {}),
      ...(updates.scale ? { scale: [...updates.scale] as Vec3 } : {}),
    } : null;
    // Dolabın arkasına yerleşmiş çekmece kasaları (ayrı gövdeler) dolapla AYNI ANDA, katı cisim gibi taşınır / döner (eşitlemeyi beklemez).
    const hosted = bodyXf && (bodyXf.position || bodyXf.rotation) ? hostedDrawerShapeIds(state, id) : null;
    const carry = hosted?.size ? rigidXformMap(sh, { position: bodyXf!.position ?? sh.position, rotation: bodyXf!.rotation ?? sh.rotation }) : null;
    const shapes = state.shapes.map((s): Shape => {
      if (s.id === id) return { ...s, ...updates };
      if (bodyXf && s.type === 'panel' && (s.parameters as any)?.parentShapeId === id) return { ...s, ...bodyXf };
      if (carry && hosted!.has(s.id)) return { ...s, ...carry(s) };
      if (!sh.groupId || s.groupId !== sh.groupId || !moved) return s;
      const pd = updates.position ? [0, 1, 2].map(i => updates.position![i] - sh.position[i]) : [0, 0, 0];
      const rd = updates.rotation ? [0, 1, 2].map(i => updates.rotation![i] - sh.rotation[i]) : [0, 0, 0];
      const sd = updates.scale ? [0, 1, 2].map(i => updates.scale![i] / sh.scale[i]) : [1, 1, 1];
      return { ...s, ...applyXformDelta(s, { pd, rd, sd }) };
    });
    return { shapes };
  }),

  deleteShape: (id) => set((state) => {
    // Dolapla birlikte arkasına yerleşmiş çekmece kasaları (ayrı gövdeler) da gider; kasanın kendisi silinirse yalnız o çekmece kalkar.
    const hosted = state.drawerUnits.filter(u => u.shapeId === id && u.bodyId).map(u => u.bodyId as string);
    const bodies = new Set([id, ...hosted]);
    const all = new Set([...bodies].flatMap(b => [b, ...childPanelsOf(b, state.shapes).map(s => s.id)]));
    const gone = <T extends { shapeId: string }>(list: T[]) => (hosted.length ? list.filter(g => !hosted.includes(g.shapeId)) : list);
    if (hosted.length || state.drawerUnits.some(u => u.bodyId === id)) {
      state = {
        ...state, virtualFaces: state.virtualFaces.filter(f => !hosted.includes(f.shapeId)), panelGroups: gone(state.panelGroups), doorGroups: gone(state.doorGroups),
        backGroups: gone(state.backGroups), plinthSets: gone(state.plinthSets),
      };
    }
    // MODÜL silinince yüzleri (VF) de gider — yoksa sahipsiz kalıp dosyaya yazılır, "kullanımda" sayımlarını ve malzeme listesini şişirir
    // (geçici gövde ve çekmece kasası silerken zaten ayrıca temizleniyordu; kullanıcının Sil'i temizlemiyordu). Tek PANEL silinirken
    // dokunulmaz: o yolda VF'yi çağıran kendisi siler (deleteVirtualFace).
    const isModule = state.shapes.some(s => s.id === id && s.type !== 'panel');
    return {
      virtualFaces: isModule ? state.virtualFaces.filter(f => !bodies.has(f.shapeId)) : state.virtualFaces,
      drawerUnits: state.drawerUnits.filter(u => u.shapeId !== id && u.bodyId !== id),
      drawerFit: state.drawerFit?.shapeId === id ? null : state.drawerFit,
      hingeFit: state.hingeFit?.shapeId === id ? null : state.hingeFit,
      liftFit: state.liftFit?.shapeId === id ? null : state.liftFit,
      hangerFit: state.hangerFit?.shapeId === id ? null : state.hangerFit,
      shapes: state.shapes.filter(s => !all.has(s.id)),
      // Gövdeyle birlikte raf/dikme, kapak ve arkalık grupları da gider (üye VF'leri gövdeye bağlıdır).
      panelGroups: state.panelGroups.filter(g => g.shapeId !== id),
      doorGroups: state.doorGroups.filter(g => g.shapeId !== id),
      backGroups: state.backGroups.filter(g => g.shapeId !== id),
      plinthSets: state.plinthSets.filter(g => g.shapeId !== id),
      selectedShapeId: all.has(state.selectedShapeId || '') ? null : state.selectedShapeId,
      secondarySelectedShapeId: all.has(state.secondarySelectedShapeId || '') ? null : state.secondarySelectedShapeId,
    };
  }),

  exitIsolation: () => set((s) => ({ shapes: s.shapes.map(x => ({ ...x, isolated: undefined })) })),

  selectedShapeId: null,
  // Yeni seçim hep Select aracıyla gelir; Move istenince açılır.
  selectShape: (id) => set(s => (id === s.selectedShapeId ? { selectedShapeId: id } : { selectedShapeId: id, activeTool: Tool.SELECT })),
  secondarySelectedShapeId: null,
  selectSecondaryShape: (id) => set({ secondarySelectedShapeId: id }),

  createGroup: (primaryId, secondaryId) => {
    const gid = `group-${Date.now()}`;
    set((s) => ({
      shapes: s.shapes.map(x => (x.id === primaryId ? { ...x, groupId: gid }
        : x.id === secondaryId ? { ...x, groupId: gid, isReferenceBox: true } : x)),
    }));
  },

  activeTool: Tool.SELECT, setActiveTool: (t) => set({ activeTool: t }),
  cameraType: CameraType.PERSPECTIVE, setCameraType: (t) => set({ cameraType: t }),
  viewMode: ViewMode.SOLID, setViewMode: (m) => set({ viewMode: m }),
  orthoMode: OrthoMode.OFF,
  toggleOrthoMode: () => set((s) => ({ orthoMode: s.orthoMode === OrthoMode.ON ? OrthoMode.OFF : OrthoMode.ON })),
  // Nesne yakalama — tek kaynak (Draft.ts ve sonraki tüketiciler okur).
  snapEnabled: true, setSnapEnabled: (b) => set({ snapEnabled: b }),
  snapSettings: { endpoint: true, midpoint: true, center: true, quadrant: true, perpendicular: true, intersection: true, tangent: false, nearest: false },
  toggleSnapSetting: (t) => set((s) => ({ snapSettings: { ...s.snapSettings, [t]: !s.snapSettings[t] } })),
  opencascadeLoading: false, setOpenCascadeLoading: (l) => set({ opencascadeLoading: l }),


  showOutlines: readOutlinePref(), setShowOutlines: (b) => { writeOutlinePref(b); set({ showOutlines: b }); },
  selectedPanelRow: null, selectedPanelRowParentId: null,
  // Tek panel seçimi grup seçimini düşürür (ikisi aynı anda olmaz).
  setSelectedPanelRow: (i, parentId) => set({ ...(i !== null ? NO_GROUP_SEL : { panelPick: null, panelPickHover: null }), selectedPanelRow: i, selectedPanelRowParentId: parentId || null }),
  panelPick: null, panelPickHover: null,
  pickPanel: (p) => set({ ...NO_GROUP_SEL, panelPick: p, selectedPanelRow: `vf-${p.ids[p.at]}`, selectedPanelRowParentId: p.shapeId }),
  hidePanelPick: () => set((s) => (s.panelPick?.open ? { panelPick: { ...s.panelPick, open: false }, panelPickHover: null } : s)),
  setPanelPickHover: (id) => set((s) => (s.panelPickHover === id ? s : { panelPickHover: id })),
  facePick: null,
  setFacePick: (p) => set((s) => (s.facePick === p ? s : { facePick: p, panelPickHover: null })),
  panelSelectMode: false,
  // Modül kipine dönmek odağı da bırakır (katalogdaki modül düzenlenirken odak kalır: sahnede ondan başka iş yok).
  setPanelSelectMode: (b) => set((s) => ({ ...NO_GROUP_SEL, panelSelectMode: b, selectedPanelRowParentId: null, focusId: b || s.tempBodyId ? s.focusId : null })),
  focusId: null, setFocus: (id) => set((s) => (s.focusId === id ? s : { focusId: id })),
  focusLevel: readFocusLevel(), setFocusLevel: (n, only) => {
    const v = Math.max(0, Math.min(100, Math.round(Number.isFinite(n) ? n : 0)));
    if (v === 0) { get().setFocusBlur(false); return; }
    try { localStorage.setItem(FOCUS_LEVEL_KEY, String(v)); } catch { /* depolama yok: yalnız oturum içi */ }
    if (only) { set({ focusLevel: v }); return; }
    set({ focusLevel: v, focusSolo: false }); if (!get().focusBlur) get().setFocusBlur(true);
  },
  focusBlur: readFocusPref(), setFocusBlur: (b) => { try { localStorage.setItem(FOCUS_PREF_KEY, b ? '1' : '0'); } catch { /* depolama yok: yalnız oturum içi */ } set({ focusBlur: b, focusSolo: false }); },
  focusSolo: false, setFocusSolo: (b) => set({ focusSolo: b }),
  tempBodyId: null,
  sidebarOpenTick: 0, requestSidebarOpen: () => set((s) => ({ sidebarOpenTick: s.sidebarOpenTick + 1 })),
  sidebarCloseTick: 0, requestSidebarClose: () => set((s) => ({ sidebarCloseTick: s.sidebarCloseTick + 1 })),
  sidebarInset: 0, setSidebarInset: (px) => { if (get().sidebarInset !== px) set({ sidebarInset: px }); },
  sceneExtrudePanelId: null, sceneExtrudePlane: false,
  setSceneExtrudePanelId: (id, plane = false) => {
    const s = get();
    if (s.sceneExtrudePanelId === id && (!id || s.sceneExtrudePlane === plane)) return;
    const prev = s.sceneExtrudePanelId;
    const dropFace = !!prev && s.faceExtrudeMode && s.faceExtrudeTargetPanelId === prev && !s.faceExtrudeCavityGroupId && !s.faceExtrudePlinthId;
    set({ sceneExtrudePanelId: id, sceneExtrudePlane: !!id && plane, ...(dropFace ? { faceExtrudeMode: false, faceExtrudeSelectedFace: null, faceExtrudeRefCandidate: null, faceExtrudeTargetPanelId: null } : {}) });
  },
  sceneExStatus: null,
  setSceneExStatus: (v) => {
    const c = get().sceneExStatus;
    if (c === v || (c && v && JSON.stringify(c) === JSON.stringify(v))) return;
    set({ sceneExStatus: v });
  },

  panelGroups: [],
  addPanelGroup: (g) => set((s) => ({ panelGroups: [...s.panelGroups, g] })),
  updatePanelGroup: (id, u) => set((s) => ({ panelGroups: patchById(s.panelGroups, id, u) })),
  deletePanelGroup: (id) => set((s) => ({
    panelGroups: s.panelGroups.filter(g => g.id !== id),
    selectedPanelGroupId: s.selectedPanelGroupId === id ? null : s.selectedPanelGroupId,
  })),
  selectedPanelGroupId: null,
  setSelectedPanelGroupId: (id) => set({ ...(id ? NO_GROUP_SEL : {}), selectedPanelGroupId: id }),
  volumePickMode: null,
  setVolumePickMode: (m, groupId = null, adjustable = false, bay = false) => set({
    ...(m ? pickModesOff() : {}),
    volumePickMode: m, volumePickGroupId: m ? groupId : null, volumePickCandidates: [], volumePickIndex: 0, volumePickAdjustable: !!m && m === 'shelf' && adjustable,
    volumePickBay: !!m && bay, placementClearance: {},
  }),
  volumePickBay: false, bayDraft: null, setBayDraft: (d) => set({ ...(d ? pickModesOff() : {}), bayDraft: d }),
  volumePickGroupId: null, volumePickAdjustable: false,
  placementPinRow: DEFAULT_PIN_ROW, setPlacementPinRow: (r) => set(s => ({ placementPinRow: { ...s.placementPinRow, ...r } })),
  placementClearance: {}, setPlacementClearance: (c) => set(s => ({ placementClearance: { ...s.placementClearance, ...c } })),
  volumePickCandidates: [], volumePickIndex: 0,
  setVolumePick: (c, i) => set({ volumePickCandidates: c, volumePickIndex: i }),
  insertVirtualFacesAfter: (afterId, vfs) => set((s) => {
    const idx = afterId ? s.virtualFaces.findIndex(f => f.id === afterId) : -1;
    if (idx < 0) return { virtualFaces: [...s.virtualFaces, ...vfs] };
    const out = s.virtualFaces.slice();
    out.splice(idx + 1, 0, ...vfs);
    return { virtualFaces: out };
  }),

  doorGroups: [],
  addDoorGroup: (g) => set((s) => ({ doorGroups: [...s.doorGroups, g] })),
  updateDoorGroup: (id, u) => set((s) => ({ doorGroups: patchById(s.doorGroups, id, u) })),
  deleteDoorGroup: (id) => set((s) => ({
    doorGroups: s.doorGroups.filter(g => g.id !== id),
    selectedDoorGroupId: s.selectedDoorGroupId === id ? null : s.selectedDoorGroupId,
  })),
  selectedDoorGroupId: null,
  setSelectedDoorGroupId: (id) => set({ ...(id ? NO_GROUP_SEL : {}), selectedDoorGroupId: id }),
  doorRefPickGroupId: null,
  setDoorRefPickGroupId: (id) => set({ doorRefPickGroupId: id }),
  doorPickMode: false,
  setDoorPickMode: (b) => set({ ...(b ? pickModesOff() : {}), doorPickMode: b, doorPickCandidates: [], doorPickIndex: 0 }),
  doorPickCandidates: [], doorPickIndex: 0,
  setDoorPick: (c, i) => set({ doorPickCandidates: c, doorPickIndex: i }),
  doorPickPlacement: 'outer', setDoorPickPlacement: (p) => set({ doorPickPlacement: p }),

  backGroups: [],
  addBackGroup: (g) => set((s) => ({ backGroups: [...s.backGroups, g] })),
  updateBackGroup: (id, u) => set((s) => ({ backGroups: patchById(s.backGroups, id, u) })),
  deleteBackGroup: (id) => set((s) => ({
    backGroups: s.backGroups.filter(g => g.id !== id),
    selectedBackGroupId: s.selectedBackGroupId === id ? null : s.selectedBackGroupId,
  })),
  selectedBackGroupId: null,
  backFocusVfIds: [],
  setBackFocusVfIds: (ids) => set((s) => {
    const same = s.backFocusVfIds.length === ids.length && s.backFocusVfIds.every((x, i) => x === ids[i]);
    return same ? {} : { backFocusVfIds: ids };
  }),
  setSelectedBackGroupId: (id) => set({ ...(id ? NO_GROUP_SEL : {}), selectedBackGroupId: id }),
  backRefPickGroupId: null,
  setBackRefPickGroupId: (id) => set({ backRefPickGroupId: id }),
  backPickMode: false,
  setBackPickMode: (b) => set({ ...(b ? pickModesOff() : {}), backPickMode: b, backPickCandidates: [], backPickIndex: 0 }),
  backPickCandidates: [], backPickIndex: 0,
  setBackPick: (c, i) => set({ backPickCandidates: c, backPickIndex: i }),
  backPickPlacement: 'outer', setBackPickPlacement: (p) => set({ backPickPlacement: p }),

  plinthSets: [],
  addPlinthSet: (ps) => set((s) => ({ plinthSets: [...s.plinthSets, ps] })),
  updatePlinthSet: (id, u) => set((s) => ({ plinthSets: patchById(s.plinthSets, id, u) })),
  deletePlinthSet: (id) => set((s) => ({
    plinthSets: s.plinthSets.filter(x => x.id !== id),
    selectedPanelRow: s.selectedPanelRow === `plinth-${id}` ? null : s.selectedPanelRow,
  })),
  plinthPickMode: false,
  setPlinthPickMode: (b) => set({ ...(b ? pickModesOff() : {}), plinthPickMode: b, plinthPickCandidates: [], plinthPickIndex: 0 }),
  plinthPickCandidates: [], plinthPickIndex: 0,
  setPlinthPick: (c, i) => set({ plinthPickCandidates: c, plinthPickIndex: i }),
  plinthPickHeight: 100, setPlinthPickHeight: (h) => set({ plinthPickHeight: Math.max(1, h), plinthPickCandidates: [], plinthPickIndex: 0 }),
  plinthPickPresetId: null, setPlinthPickPresetId: (id) => set({ plinthPickPresetId: id }),
  plinthPickLegId: null, setPlinthPickLegId: (id) => set({ plinthPickLegId: id }),
  showFaceRoles: false, setShowFaceRoles: (b) => set({ showFaceRoles: b, ...(b ? {} : { faceRoleHover: null, faceRoleMenu: null }) }),
  faceRoleMenu: null, setFaceRoleMenu: (m) => set({ faceRoleMenu: m, faceRoleHover: m && { shapeId: m.shapeId, gi: m.gi } }),
  faceRoleHover: null, setFaceRoleHover: (h) => set({ faceRoleHover: h }),

  accessoryModels: [], legModels: [], legPresets: [], accessoryLayers: [],
  setAccessoryLibrary: (lib) => set((s) => ({
    accessoryModels: lib.accessoryModels ?? s.accessoryModels, legModels: lib.legModels ?? s.legModels, legPresets: lib.legPresets ?? s.legPresets,
    accessoryLayers: lib.accessoryLayers ?? s.accessoryLayers,
  })),
  upsertAccessoryLayer: (l) => set((s) => ({ accessoryLayers: upsertById(s.accessoryLayers, l) })),
  removeAccessoryLayer: (id) => set((s) => ({ accessoryLayers: s.accessoryLayers.filter(x => x.id !== id) })),
  upsertAccessoryModel: (m) => set((s) => ({ accessoryModels: upsertById(s.accessoryModels, m) })),
  removeAccessoryModel: (id) => set((s) => ({ accessoryModels: s.accessoryModels.filter(x => x.id !== id) })),
  upsertLegModel: (m) => set((s) => ({ legModels: upsertById(s.legModels, m) })),
  removeLegModel: (id) => set((s) => ({ legModels: s.legModels.filter(x => x.id !== id) })),
  upsertLegPreset: (p) => set((s) => ({ legPresets: upsertById(s.legPresets, p) })),
  removeLegPreset: (id) => set((s) => ({ legPresets: s.legPresets.filter(x => x.id !== id) })),
  accessoryCategory: 'legs', setAccessoryCategory: (c) => set({ accessoryCategory: c }),
  drawerBoxes: [], setDrawerBoxes: (list) => set({ drawerBoxes: list }),
  sceneHidden: false,
  drawerEdit: null, setDrawerEdit: (e) => set({ drawerEdit: e, drawerHover: null }),
  drawerHover: null, setDrawerHover: (k) => set((s) => (s.drawerHover === k ? s : { drawerHover: k })),
  drawerDoorShown: false, setDrawerDoorShown: (v) => set({ drawerDoorShown: v }),
  drawerEdgeMark: null, setDrawerEdgeMark: (k) => set((s) => (s.drawerEdgeMark === k ? s : { drawerEdgeMark: k })),
  drawerStage: null, drawerBackdrop: null,
  drawerRails: [], setDrawerRails: (list) => set({ drawerRails: list }),
  railEditOpen: false, setRailEditOpen: (v) => set((s) => (s.railEditOpen === v ? s : { railEditOpen: v })),
  drawerUnits: [], setDrawerUnits: (list) => set({ drawerUnits: list }),
  drawerFit: null,
  // Akış kapak kartında yaşar: açılırken öteki kipler / seçimler kapanır, kartın kapak grubu seçili kalır.
  setDrawerFit: (f) => set((s) => ({ ...(f && !s.drawerFit ? { ...pickModesOff(), ...NO_GROUP_SEL, selectedDoorGroupId: f.groupId } : {}), drawerFit: f, drawerFitHint: null })),
  patchDrawerFit: (p) => set((s) => (s.drawerFit ? { drawerFit: { ...s.drawerFit, ...p } } : s)),
  drawerFitHint: null, setDrawerFitHint: (k) => set((s) => (s.drawerFitHint === k ? s : { drawerFitHint: k })),
  drawerSampleBusy: false,
  hinges: [], setHinges: (list) => set({ hinges: list }),
  hingeSets: [], setHingeSets: (list) => set({ hingeSets: list }),
  hingeFit: null,
  // Menteşe paneli açılınca öteki akışlar (yerleştirme kipleri, çekmece paneli) kapanır; kartın kapak grubu seçili olur.
  setHingeFit: (f) => set((s) => ({ ...(f && !s.hingeFit ? { ...pickModesOff(), ...NO_GROUP_SEL, selectedDoorGroupId: f.groupId } : {}), hingeFit: f })),
  lifts: [], setLifts: (list) => set({ lifts: list }),
  liftFit: null,
  setLiftFit: (f) => set((s) => ({ ...(f && !s.liftFit ? { ...pickModesOff(), ...NO_GROUP_SEL, selectedDoorGroupId: f.groupId } : {}), liftFit: f })),
  hangers: [], setHangers: (list) => set({ hangers: list }),
  handles: [], handlePlaces: [], setHandles: (list) => set({ handles: list }), setHandlePlaces: (list) => set({ handlePlaces: list }),
  handlePaint: null, setHandlePaint: (v) => set({ handlePaint: v }),
  hangerFit: null,
  setHangerFit: (f) => set((s) => ({ ...(f && !s.hangerFit ? { ...pickModesOff(), ...NO_GROUP_SEL, selectedBackGroupId: f.groupId } : {}), hangerFit: f })),
  setDrawerStage: (r) => set((s) => {
    const o = s.drawerStage;
    return (!r && !o) || (r && o && r.x === o.x && r.y === o.y && r.w === o.w && r.h === o.h && r.gx === o.gx && r.gy === o.gy && r.gw === o.gw && r.gh === o.gh) ? s : { drawerStage: r };
  }),
  connectors: [], upsertConnector: (c) => set((s) => ({ connectors: upsertById(s.connectors, c) })),
  removeConnector: (id) => set((s) => ({ connectors: s.connectors.filter(x => x.id !== id) })), setConnectors: (list) => set({ connectors: list }),
  connectorLayouts: [], setConnectorLayouts: (list) => set({ connectorLayouts: list }),
  panelTypeConfig: { rules: {}, surfaces: {} }, setPanelTypeConfig: (c) => set({ panelTypeConfig: c }),
  edgeBandConfig: DEFAULT_EDGE_BANDS, setEdgeBandConfig: (c) => set({ edgeBandConfig: c }),
  placementPanelType: null, setPlacementPanelType: (t) => set({ placementPanelType: t }),
  objectLayers: {}, setObjectLayer: (key, id) => set(st => { const o = { ...st.objectLayers }; if (id) o[key] = id; else delete o[key]; return { objectLayers: o }; }),
  placementLayerId: null, setPlacementLayerId: (id) => set({ placementLayerId: id }),
  placementConnectorSets: {}, setPlacementConnectorSet: (g, id) => set(s => {
    const next = { ...s.placementConnectorSets }; if (id === undefined) delete next[g]; else next[g] = id;
    return { placementConnectorSets: next };
  }),

  quickBodyMode: false,
  setQuickBodyMode: (b) => set({ ...(b ? pickModesOff() : {}), quickBodyMode: b }),
  joinMode: true, setJoinMode: (b) => set({ joinMode: b }),
  splitTool: null,
  splitSeed: null,
  setSplitTool: (t) => set(s => ({ ...(t ? { ...pickModesOff(), ...NO_GROUP_SEL } : {}), splitTool: t, splitSeed: t && typeof s.selectedPanelRow === 'string' ? s.selectedPanelRow : null })),
  quickBodyConfig: DEFAULT_QUICK_BODY,
  setQuickBodyConfig: (patch) => set((s) => ({ quickBodyConfig: { ...s.quickBodyConfig, ...patch } })),
  quickBodyBusy: false, setQuickBodyBusy: (b) => set({ quickBodyBusy: b }),
  engineBusy: null,

  raycastMode: false,
  setRaycastMode: (b) => set({ ...(b ? pickModesOff() : {}), raycastMode: b, raycastPendingVf: null }),
  raycastPendingVf: null, setRaycastPendingVf: (v) => set({ raycastPendingVf: v }),
  placementName: '', setPlacementName: (s) => set({ placementName: s }),

  faceExtrudeMode: false,
  setFaceExtrudeMode: (b) => set({
    refIsolateId: null, refPickNote: null,
    faceExtrudeMode: b, faceExtrudeSelectedFace: null, faceExtrudeClickPoint: null, faceExtrudeCavityFaceNormal: null,
    ...(!b ? { faceExtrudeTargetPanelId: null, faceExtrudeRefCandidate: null, faceExtrudeCavityGroupId: null, faceExtrudePlinthId: null } : {}),
  }),
  faceExtrudeTargetPanelId: null,
  setFaceExtrudeTargetPanelId: (id) => set({
    faceExtrudeTargetPanelId: id, refIsolateId: null,
    ...(id ? { faceExtrudeCavityGroupId: null, faceExtrudeCavityFaceNormal: null, faceExtrudePlinthId: null } : {}),
  }),
  faceExtrudeCavityGroupId: null,
  setFaceExtrudeCavityGroupId: (id) => set({ faceExtrudeCavityGroupId: id, refIsolateId: null,
    ...(id ? { faceExtrudeTargetPanelId: null, faceExtrudePlinthId: null } : {}) }),
  faceExtrudePlinthId: null,
  setFaceExtrudePlinthId: (id) => set({ faceExtrudePlinthId: id, faceExtrudeSelectedFace: null, faceExtrudeCavityFaceNormal: null,
    ...(id ? { faceExtrudeTargetPanelId: null, faceExtrudeCavityGroupId: null } : {}) }),
  faceExtrudeCavityFaceNormal: null, setFaceExtrudeCavityFaceNormal: (n) => set({ faceExtrudeCavityFaceNormal: n }),
  faceExtrudeSelectedFace: null, setFaceExtrudeSelectedFace: (i) => set({ faceExtrudeSelectedFace: i, refIsolateId: null, refPickNote: null }),
  faceExtrudeClickPoint: null, setFaceExtrudeClickPoint: (p) => set({ faceExtrudeClickPoint: p }),
  faceExtrudeValueMode: 'dyn', setFaceExtrudeValueMode: (m) => set({ faceExtrudeValueMode: m, refIsolateId: null, refPickNote: null }),
  // Referans yüzü seçildi (ya da seçim bırakıldı): yalnız bırakma biter.
  faceExtrudeRefCandidate: null, setFaceExtrudeRefCandidate: (v) => set({ faceExtrudeRefCandidate: v, refIsolateId: null, refPickNote: null }),
  refIsolateId: null, setRefIsolateId: (id) => set({ refIsolateId: id, refPickNote: null }),
  refPickNote: null, setRefPickNote: (t) => set(s => (s.refPickNote === t ? s : { refPickNote: t })),

  panelMoveMode: false,
  setPanelMoveMode: (b) => set({
    panelMoveMode: b,
    ...(!b ? {
      panelMoveTargetPanelId: null, panelMoveAxis: null, panelMoveValueMode: 'dyn' as const,
      panelMoveRefSourceVertex: null, panelMoveRefTargetPanelId: null, panelMoveRefTargetVertex: null,
    } : {}),
  }),
  panelMoveTargetPanelId: null, setPanelMoveTargetPanelId: (id) => set({ panelMoveTargetPanelId: id }),
  panelMoveAxis: null, setPanelMoveAxis: (a) => set({ panelMoveAxis: a }),
  panelMoveValueMode: 'dyn',
  setPanelMoveValueMode: (m) => set({ panelMoveValueMode: m, panelMoveRefSourceVertex: null, panelMoveRefTargetPanelId: null, panelMoveRefTargetVertex: null }),
  panelMoveRefSourceVertex: null, setPanelMoveRefSourceVertex: (v) => set({ panelMoveRefSourceVertex: v }),
  panelMoveRefTargetPanelId: null, setPanelMoveRefTargetPanelId: (id) => set({ panelMoveRefTargetPanelId: id }),
  panelMoveRefTargetVertex: null, setPanelMoveRefTargetVertex: (v) => set({ panelMoveRefTargetVertex: v }),

  // Giriş/çıkışta alt durum sıfırlanır; hedef panel id girişte korunur (satır düğmesi onu hemen önce yazar).
  panelRotateMode: false,
  setPanelRotateMode: (b) => set({
    panelRotateMode: b, refIsolateId: null, refPickNote: null,
    panelRotatePivot: null, panelRotateAxis: null,
    panelRotateValueMode: b ? 'dyn' : null, panelRotateRefArmVertex: null, panelRotateRefFace: null,
    ...(!b ? { panelRotateTargetPanelId: null } : {}),
  }),
  panelRotateTargetPanelId: null, setPanelRotateTargetPanelId: (id) => set({ panelRotateTargetPanelId: id }),
  panelRotatePivot: null, setPanelRotatePivot: (p) => set({ panelRotatePivot: p, refIsolateId: null }),
  panelRotateAxis: null, setPanelRotateAxis: (a) => set({ panelRotateAxis: a, refIsolateId: null }),
  // Mod seçimi/değişimi akışı BAŞA alır (yarım kalmış seçim taşınmaz).
  panelRotateValueMode: null,
  setPanelRotateValueMode: (m) => set({
    panelRotateValueMode: m, panelRotatePivot: null, panelRotateAxis: null, refIsolateId: null, refPickNote: null,
    panelRotateRefArmVertex: null, panelRotateRefFace: null,
  }),
  panelRotateRefArmVertex: null, setPanelRotateRefArmVertex: (v) => set({ panelRotateRefArmVertex: v, refIsolateId: null }),
  // Yüz seçimi hedef paneli de belirler.
  panelRotateRefFace: null, setPanelRotateRefFace: (f) => set({ panelRotateRefFace: f, refIsolateId: null, refPickNote: null }),

  virtualFaces: [],
  // Gövde paneli varsayılan 'Panel' adını alır (description = satır adı); iç üyelerin adı grup adından gelir.
  addVirtualFace: (v) => set((s) => ({ virtualFaces: [...s.virtualFaces, (!v.interior && !v.description) ? { ...v, description: 'Panel' } : v] })),
  updateVirtualFace: (id, u) => set((s) => ({ virtualFaces: patchById(s.virtualFaces, id, u) })),
  deleteVirtualFace: (id) => set((s) => ({ virtualFaces: s.virtualFaces.filter(f => f.id !== id) })),
  // Sürüklenen grup hedefin ÖNCESİNE (null = sona) taşınır; diğer şekillerin VF'leri yerinde kalır.
  reorderVirtualFaceGroup: (shapeId, fromIds, toGroupFirstId) => {
    const ids = get().virtualFaces.filter(f => f.shapeId === shapeId).map(f => f.id), moved = new Set(fromIds), rest = ids.filter(id => !moved.has(id));
    const at = toGroupFirstId === null ? rest.length : rest.indexOf(toGroupFirstId);
    if (at >= 0) get().setVirtualFaceOrder(shapeId, [...rest.slice(0, at), ...ids.filter(id => moved.has(id)), ...rest.slice(at)]);
    requestRebuild(shapeId);
  },
  setVirtualFaceOrder: (shapeId, ids) => set((s) => {
    const was = s.virtualFaces.filter(f => f.shapeId === shapeId), now = new Map(ids.map((id, i) => [id, i])), old = new Map(was.map((f, i) => [f.id, i]));
    if (ids.length !== was.length || was.some(f => !now.has(f.id))) return {};
    const turned = (a: string, b: string) => now.has(b) && (now.get(a)! < now.get(b)!) !== (old.get(a)! < old.get(b)!);
    // Köşe ucu kaydı eski sıraya göreydi: çiftin sırası döndüyse düşer, köşeyi yeni sıra belirler.
    const queue = [...was].sort((a, b) => now.get(a.id)! - now.get(b.id)!)
      .map(f => (f.cornerEnds?.some(e => turned(f.id, e.at)) ? { ...f, cornerEnds: f.cornerEnds.filter(e => !turned(f.id, e.at)) } : f));
    // Raf / dikme grupları birbirini `createdAt` sırasıyla sınırlar: sıraları değiştiyse o da listeye uyar.
    const order = [...new Set(queue.map(f => f.groupId).filter((g): g is string => !!g))], before = [...new Set(was.map(f => f.groupId).filter(Boolean))];
    const times = order.map(id => s.panelGroups.find(g => g.id === id)?.createdAt ?? 0).sort((a, b) => a - b);
    for (let i = 1; i < times.length; i++) times[i] = Math.max(times[i], times[i - 1] + 1);
    return {
      virtualFaces: s.virtualFaces.map(f => (f.shapeId === shapeId ? queue.shift()! : f)),
      ...(order.some((id, i) => id !== before[i]) ? { panelGroups: s.panelGroups.map(g => (order.includes(g.id) ? { ...g, createdAt: times[order.indexOf(g.id)] } : g)) } : {}),
    };
  }),
})));
/* ───── ARAYÜZ KAPISI (düşük özellikli cihaz) ─────
   Motor bir dolabı üretirken depoya panel başına, geçiş başına yazar (sonraki panel güncel ayak izini depodan okur). Eskiden HER yazım bütün
   arayüzü (parça listesi, kartlar, sahne bileşenleri) yeniden çizdiriyordu: ara geçişlerin hemen değişecek geometrisi için kenar çizgileri
   çıkarılıyor, ekran kartına yükleniyor, liste baştan kuruluyordu — ölçümde bir işlemin CPU süresinin %25–40'ı. Kapı kapalıyken (`held`) depo
   yine anında yazılır ve `getState()` hep güncel durumu verir (motorun ve servislerin okuduğu değişmez; `useAppStore.subscribe` dinleyicileri de
   eskisi gibi anında çağrılır); yalnız REACT BİLEŞENLERİNE haber toplu gider: motor tarayıcıya kare verdiğinde ve iş bitince (`flush`).
   Ana iş parçacığı boş kalırsa (motor işçiyi bekliyor) en geç 250 ms'de bir yine de haber verilir. */
const _uiListeners = new Set<() => void>();
const uiNotify = (): void => { uiGate.dirty = false; for (const l of [..._uiListeners]) l(); };
let _uiLate: ReturnType<typeof setTimeout> | 0 = 0;
export const uiGate = {
  /** kapıyı tutan iş sayısı (0 = açık: her değişim anında bildirilir) */ held: 0,
  /** bildirilmemiş değişim var */ dirty: false,
  hold(): void { uiGate.held++; },
  release(): void { if (uiGate.held > 0 && --uiGate.held === 0) uiGate.flush(); },
  /** Bekleyen değişimi arayüze bildirir (değişim yoksa hiçbir şey yapmaz). */
  flush(): void { if (_uiLate) { clearTimeout(_uiLate); _uiLate = 0; } if (uiGate.dirty) uiNotify(); },
};
appApi.subscribe(() => {
  if (uiGate.held <= 0) { uiNotify(); return; }
  uiGate.dirty = true;
  if (!_uiLate) _uiLate = setTimeout(() => { _uiLate = 0; if (uiGate.dirty) uiNotify(); }, 250);
});
/** Bileşenlerin abone olduğu yüz: durum ve yazım asıl deponun, abonelik kapıdan geçer. */
const uiApi: StoreApi<AppState> = {
  ...appApi,
  subscribe: (listener => { const l = listener as unknown as () => void; _uiListeners.add(l); return () => { _uiListeners.delete(l); }; }) as StoreApi<AppState>['subscribe'],
};
export const useAppStore: UseBoundStore<StoreApi<AppState>> = Object.assign(
  ((selector?: (s: AppState) => unknown) => useStore(uiApi, selector as (s: AppState) => unknown)) as UseBoundStore<StoreApi<AppState>>, appApi);

/** Yalnız istenen alanlara abone olur (shallow); tüm store'a abonelik her değişiklikte yeniden çizdirir. */
export function useStoreFields<K extends keyof AppState>(...keys: K[]): Pick<AppState, K> {
  return useAppStore(useShallow((s: AppState) => {
    const o = {} as Pick<AppState, K>;
    for (const k of keys) o[k] = s[k];
    return o;
  }));
}

/* GEOMETRİ ÇÖPÜ (bellek). Panel / gövde yeniden üretilince eski BufferGeometry yalnız JS'ten düşürülüyordu; three, dispose()
   çağrılmadan GPU tamponlarını ve köşe dizisi durumunu (VAO) bırakmaz → her yeniden üretimde (ölçü değişimi, taşıma, bağlayıcı) GPU ve JS belleği
   büyüyordu (ölçüm: 7 panellik gövdede yeniden üretim başına +8 geometri). Şekil listesinden düşen geometri, kısa bir bekleme sonrası hâlâ hiçbir
   şekilde (geometry / ungroovedGeometry) kullanılmıyorsa dispose edilir. Dispose yalnız GPU kopyasını bırakır: aynı geometri sonradan yeniden
   çizilirse (atölyeden dönen sahne, önbellek isabeti) three onu kendiliğinden yeniden yükler — davranış değişmez. */
const _geoDrop = new Set<THREE.BufferGeometry>();
let _geoSweep: ReturnType<typeof setTimeout> | 0 = 0;
const shapeGeos = (s: Shape): Array<THREE.BufferGeometry | undefined> => [s.geometry, s.ungroovedGeometry];
useAppStore.subscribe((st, prev) => {
  if (st.shapes === prev.shapes) return;
  for (const s of prev.shapes) for (const g of shapeGeos(s)) if (g) _geoDrop.add(g);
  if (_geoSweep) return;
  _geoSweep = setTimeout(() => {
    _geoSweep = 0;
    // Canlı = çizilen geometri. Yalnız `ungroovedGeometry` olarak kalan (kesilmemiş, artık çizilmeyen ağ) GPU'dan bırakılır; JS kopyası ayak izi
    // hesabı için yerinde durur.
    const live = new Set<THREE.BufferGeometry>();
    for (const s of useAppStore.getState().shapes) if (s.geometry) live.add(s.geometry);
    for (const g of _geoDrop) if (!live.has(g)) g.dispose();
    _geoDrop.clear();
  }, 1500);
});
