// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolBrandPage } from "../../catalog-schemas.ts";
import type { CapturedPages, Wire } from "./types.ts";

const brandPagesRaw = {
  first: [
    {
      params: {
        page: 0,
        size: 1000,
      },
      pages: [
        {
          brands: [
            {
              id: 1099186,
              name: "Thunder Bay; Pop edition",
              luxe: false,
            },
            {
              id: 1510151,
              name: "Time Life Book",
              luxe: false,
            },
            {
              id: 1001391,
              name: "Tiryaki Şifa Bahçesi",
              luxe: false,
            },
            {
              id: 2877362,
              name: "Tohfah",
              luxe: false,
            },
            {
              id: 944914,
              name: "Tom Davies",
              luxe: false,
            },
            {
              id: 2985541,
              name: "Toni-C Richardson",
              luxe: false,
            },
            {
              id: 2494000,
              name: "Toniiq",
              luxe: false,
            },
            {
              id: 1165072,
              name: "Topos Yayınları",
              luxe: false,
            },
            {
              id: 2755748,
              name: "Tory Burch logo",
              luxe: false,
            },
            {
              id: 2999249,
              name: "Total Keratin Complex",
              luxe: false,
            },
            {
              id: 2983823,
              name: "ToyMarkt",
              luxe: false,
            },
            {
              id: 2936434,
              name: "Tradyons Fashion",
              luxe: false,
            },
            {
              id: 1362629,
              name: "Turwax",
              luxe: false,
            },
            {
              id: 975935,
              name: "Tuzlu Butik",
              luxe: false,
            },
            {
              id: 2924185,
              name: "U Paqu",
              luxe: false,
            },
            {
              id: 1364085,
              name: "UNI-WELD PRO",
              luxe: false,
            },
            {
              id: 2926337,
              name: "UTI CRA",
              luxe: false,
            },
            {
              id: 997849,
              name: "Uitgeverij Luster",
              luxe: false,
            },
            {
              id: 1101487,
              name: "Ullmann Publishing",
              luxe: false,
            },
            {
              id: 997899,
              name: "Ullmann Yayınevi",
              luxe: false,
            },
            {
              id: 1028680,
              name: "Ulusal Dekorasyon",
              luxe: false,
            },
            {
              id: 2974754,
              name: "UmmSaIeh",
              luxe: false,
            },
            {
              id: 1165132,
              name: "Usak Yayınları",
              luxe: false,
            },
            {
              id: 1667556,
              name: "Uyar Av Malzemeleri",
              luxe: false,
            },
            {
              id: 1862305,
              name: "Uyaroğlu",
              luxe: false,
            },
            {
              id: 1165144,
              name: "Uyurgezer Yayıncılık",
              luxe: false,
            },
            {
              id: 3047735,
              name: "UĞUR BÖEÇİGİ BEŞİK VE MOBİLYA",
              luxe: false,
            },
            {
              id: 1927940,
              name: "VARDEX",
              luxe: false,
            },
            {
              id: 2949096,
              name: "VELMOR CANDLE",
              luxe: false,
            },
            {
              id: 2980212,
              name: "VENTUS PRİME 4 K135",
              luxe: false,
            },
          ],
        },
      ],
    },
  ],
  second: [
    {
      params: {
        page: 1,
        size: 1000,
      },
      pages: [
        {
          brands: [
            {
              id: 1578339,
              name: "137 TMP ROASTERY",
              luxe: false,
            },
            {
              id: 3069912,
              name: "1371567",
              luxe: false,
            },
            {
              id: 2811218,
              name: "1373300",
              luxe: false,
            },
            {
              id: 3072561,
              name: "1373776",
              luxe: false,
            },
            {
              id: 3077528,
              name: "1373929",
              luxe: false,
            },
            {
              id: 2877813,
              name: "137698",
              luxe: false,
            },
            {
              id: 3077008,
              name: "1377941",
              luxe: false,
            },
            {
              id: 2921513,
              name: "1379952",
              luxe: false,
            },
            {
              id: 2877614,
              name: "138022",
              luxe: false,
            },
            {
              id: 2791401,
              name: "138128",
              luxe: false,
            },
            {
              id: 3031048,
              name: "13AM GAMES",
              luxe: false,
            },
            {
              id: 2395901,
              name: "13eme Note",
              luxe: false,
            },
            {
              id: 1439169,
              name: "13handcrafted",
              luxe: false,
            },
            {
              id: 1609697,
              name: "13peas",
              luxe: false,
            },
            {
              id: 1860078,
              name: "14 14 Ceramics",
              luxe: false,
            },
            {
              id: 1099165,
              name: "14 AYAR",
              luxe: false,
            },
            {
              id: 2233934,
              name: "14 Bros",
              luxe: false,
            },
            {
              id: 1900507,
              name: "14 Design",
              luxe: false,
            },
            {
              id: 1041757,
              name: "14 Fashion",
              luxe: false,
            },
            {
              id: 1066534,
              name: "14 KUYUMCULUK",
              luxe: false,
            },
            {
              id: 1025990,
              name: "14 butik vitrin",
              luxe: false,
            },
            {
              id: 1802864,
              name: "14 günde",
              luxe: false,
            },
            {
              id: 1086849,
              name: "14 ŞUBAT",
              luxe: false,
            },
            {
              id: 2833984,
              name: "1413524",
              luxe: false,
            },
            {
              id: 2917797,
              name: "1416384",
              luxe: false,
            },
            {
              id: 3054943,
              name: "142 Helmets",
              luxe: false,
            },
            {
              id: 2900056,
              name: "1425492",
              luxe: false,
            },
            {
              id: 2414271,
              name: "143 Girl",
              luxe: false,
            },
            {
              id: 2665732,
              name: "1434 Polo State",
              luxe: false,
            },
            {
              id: 1421734,
              name: "14347",
              luxe: false,
            },
          ],
        },
      ],
    },
  ],
  "past-the-end": [
    {
      params: {
        page: 99999,
        size: 1000,
      },
      pages: [
        {
          brands: null,
        },
      ],
    },
  ],
};

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const brandPages: Record<string, CapturedPages<Wire<typeof TrendyolBrandPage>>[]> =
  brandPagesRaw;
