// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolLocationList } from "../../location-schemas.ts";
import type { CapturedPages, Wire } from "./types.ts";

const azerbaijanCityCapturesRaw = [
  {
    params: {},
    pages: [
      [
        {
          id: 200,
          name: "Abşeron",
          code: "87",
        },
        {
          id: 201,
          name: "Ağcabədi",
          code: "319",
        },
        {
          id: 202,
          name: "Ağdam",
          code: "",
        },
        {
          id: 203,
          name: "Ağdaş",
          code: "263",
        },
        {
          id: 204,
          name: "Ağstafa",
          code: "264",
        },
        {
          id: 205,
          name: "Ağsu",
          code: "265",
        },
        {
          id: 206,
          name: "Astara",
          code: "266",
        },
        {
          id: 207,
          name: "Babək",
          code: "",
        },
        {
          id: 208,
          name: "Bakı",
          code: "1",
        },
        {
          id: 209,
          name: "Balakən",
          code: "268",
        },
        {
          id: 210,
          name: "Beyləqan",
          code: "269",
        },
        {
          id: 211,
          name: "Bərdə",
          code: "270",
        },
        {
          id: 212,
          name: "Biləsuvar",
          code: "271",
        },
        {
          id: 213,
          name: "Cəbrayıl",
          code: "",
        },
        {
          id: 214,
          name: "Cəlilabad",
          code: "272",
        },
        {
          id: 215,
          name: "Culfa",
          code: "",
        },
        {
          id: 216,
          name: "Daşkəsən",
          code: "273",
        },
        {
          id: 217,
          name: "Füzuli",
          code: "320",
        },
        {
          id: 218,
          name: "Gədəbəy",
          code: "275",
        },
        {
          id: 219,
          name: "Gəncə",
          code: "262",
        },
        {
          id: 220,
          name: "Goranboy",
          code: "276",
        },
        {
          id: 221,
          name: "Göyçay",
          code: "277",
        },
        {
          id: 222,
          name: "Göygöl",
          code: "278",
        },
        {
          id: 224,
          name: "Hacıqabul",
          code: "280",
        },
        {
          id: 225,
          name: "İmişli",
          code: "284",
        },
        {
          id: 226,
          name: "İsmayıllı",
          code: "285",
        },
        {
          id: 227,
          name: "Kəlbəcər",
          code: "",
        },
        {
          id: 228,
          name: "Kəngərli",
          code: "",
        },
        {
          id: 229,
          name: "Kürdəmir",
          code: "286",
        },
        {
          id: 230,
          name: "Laçın",
          code: "",
        },
        {
          id: 231,
          name: "Lerik",
          code: "294",
        },
        {
          id: 232,
          name: "Lənkəran",
          code: "295",
        },
        {
          id: 233,
          name: "Masallı",
          code: "297",
        },
        {
          id: 234,
          name: "Mingəçevir",
          code: "298",
        },
        {
          id: 235,
          name: "Naftalan",
          code: "318",
        },
        {
          id: 236,
          name: "Naxçıvan",
          code: "",
        },
        {
          id: 237,
          name: "Neftçala",
          code: "299",
        },
        {
          id: 238,
          name: "Oğuz",
          code: "300",
        },
        {
          id: 239,
          name: "Ordubad",
          code: "",
        },
        {
          id: 240,
          name: "Qax",
          code: "287",
        },
        {
          id: 241,
          name: "Qazax",
          code: "288",
        },
        {
          id: 242,
          name: "Qəbələ",
          code: "289",
        },
        {
          id: 243,
          name: "Qobustan",
          code: "290",
        },
        {
          id: 245,
          name: "Quba",
          code: "292",
        },
        {
          id: 246,
          name: "Qubadlı",
          code: "",
        },
        {
          id: 247,
          name: "Qusar",
          code: "293",
        },
        {
          id: 248,
          name: "Saatlı",
          code: "301",
        },
        {
          id: 249,
          name: "Sabirabad",
          code: "302",
        },
        {
          id: 252,
          name: "Salyan",
          code: "303",
        },
        {
          id: 254,
          name: "Samux",
          code: "304",
        },
        {
          id: 255,
          name: "Sədərək",
          code: "",
        },
        {
          id: 260,
          name: "Siyəzən",
          code: "305",
        },
        {
          id: 261,
          name: "Sumqayıt",
          code: "19",
        },
        {
          id: 250,
          name: "Şabran",
          code: "306",
        },
        {
          id: 251,
          name: "Şahbuz",
          code: "",
        },
        {
          id: 253,
          name: "Şamaxı",
          code: "307",
        },
        {
          id: 256,
          name: "Şəki",
          code: "308",
        },
        {
          id: 257,
          name: "Şəmkir",
          code: "309",
        },
        {
          id: 258,
          name: "Şərur",
          code: "",
        },
        {
          id: 259,
          name: "Şirvan",
          code: "310",
        },
        {
          id: 262,
          name: "Şuşa",
          code: "",
        },
        {
          id: 263,
          name: "Tərtər",
          code: "311",
        },
        {
          id: 264,
          name: "Tovuz",
          code: "312",
        },
        {
          id: 265,
          name: "Ucar",
          code: "313",
        },
        {
          id: 266,
          name: "Xaçmaz",
          code: "281",
        },
        {
          id: 267,
          name: "Xankəndi",
          code: "",
        },
        {
          id: 268,
          name: "Xızı",
          code: "282",
        },
        {
          id: 269,
          name: "Xocalı",
          code: "",
        },
        {
          id: 270,
          name: "Xocavənd",
          code: "",
        },
        {
          id: 272,
          name: "Yardımlı",
          code: "314",
        },
        {
          id: 273,
          name: "Yevlax",
          code: "315",
        },
        {
          id: 274,
          name: "Zaqatala",
          code: "316",
        },
        {
          id: 275,
          name: "Zəngilan",
          code: "",
        },
        {
          id: 276,
          name: "Zərdab",
          code: "317",
        },
      ],
    ],
  },
];

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const azerbaijanCityCaptures: CapturedPages<Wire<typeof TrendyolLocationList>>[] =
  azerbaijanCityCapturesRaw;
