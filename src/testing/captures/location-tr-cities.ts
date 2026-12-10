// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolLocationList } from "../../location-schemas.ts";
import type { CapturedPages, Wire } from "./types.ts";

const turkeyCityCapturesRaw = [
  {
    params: {},
    pages: [
      [
        {
          id: 100,
          name: "Adana",
          code: "1",
        },
        {
          id: 101,
          name: "Adıyaman",
          code: "2",
        },
        {
          id: 102,
          name: "Afyonkarahisar",
          code: "3",
        },
        {
          id: 103,
          name: "Ağrı",
          code: "4",
        },
        {
          id: 167,
          name: "Aksaray",
          code: "68",
        },
        {
          id: 104,
          name: "Amasya",
          code: "5",
        },
        {
          id: 105,
          name: "Ankara",
          code: "6",
        },
        {
          id: 106,
          name: "Antalya",
          code: "7",
        },
        {
          id: 174,
          name: "Ardahan",
          code: "75",
        },
        {
          id: 107,
          name: "Artvin",
          code: "8",
        },
        {
          id: 108,
          name: "Aydın",
          code: "9",
        },
        {
          id: 109,
          name: "Balıkesir",
          code: "10",
        },
        {
          id: 173,
          name: "Bartın",
          code: "74",
        },
        {
          id: 171,
          name: "Batman",
          code: "72",
        },
        {
          id: 168,
          name: "Bayburt",
          code: "69",
        },
        {
          id: 110,
          name: "Bilecik",
          code: "11",
        },
        {
          id: 111,
          name: "Bingöl",
          code: "12",
        },
        {
          id: 112,
          name: "Bitlis",
          code: "13",
        },
        {
          id: 113,
          name: "Bolu",
          code: "14",
        },
        {
          id: 114,
          name: "Burdur",
          code: "15",
        },
        {
          id: 115,
          name: "Bursa",
          code: "16",
        },
        {
          id: 116,
          name: "Çanakkale",
          code: "17",
        },
        {
          id: 117,
          name: "Çankırı",
          code: "18",
        },
        {
          id: 118,
          name: "Çorum",
          code: "19",
        },
        {
          id: 119,
          name: "Denizli",
          code: "20",
        },
        {
          id: 120,
          name: "Diyarbakır",
          code: "21",
        },
        {
          id: 180,
          name: "Düzce",
          code: "81",
        },
        {
          id: 121,
          name: "Edirne",
          code: "22",
        },
        {
          id: 122,
          name: "Elazığ",
          code: "23",
        },
        {
          id: 123,
          name: "Erzincan",
          code: "24",
        },
        {
          id: 124,
          name: "Erzurum",
          code: "25",
        },
        {
          id: 125,
          name: "Eskişehir",
          code: "26",
        },
        {
          id: 126,
          name: "Gaziantep",
          code: "27",
        },
        {
          id: 127,
          name: "Giresun",
          code: "28",
        },
        {
          id: 128,
          name: "Gümüşhane",
          code: "29",
        },
        {
          id: 129,
          name: "Hakkari",
          code: "30",
        },
        {
          id: 130,
          name: "Hatay",
          code: "31",
        },
        {
          id: 175,
          name: "Iğdır",
          code: "76",
        },
        {
          id: 131,
          name: "Isparta",
          code: "32",
        },
        {
          id: 133,
          name: "İstanbul",
          code: "34",
        },
        {
          id: 134,
          name: "İzmir",
          code: "35",
        },
        {
          id: 145,
          name: "Kahramanmaraş",
          code: "46",
        },
        {
          id: 177,
          name: "Karabük",
          code: "78",
        },
        {
          id: 169,
          name: "Karaman",
          code: "70",
        },
        {
          id: 135,
          name: "Kars",
          code: "36",
        },
        {
          id: 136,
          name: "Kastamonu",
          code: "37",
        },
        {
          id: 137,
          name: "Kayseri",
          code: "38",
        },
        {
          id: 170,
          name: "Kırıkkale",
          code: "71",
        },
        {
          id: 138,
          name: "Kırklareli",
          code: "39",
        },
        {
          id: 139,
          name: "Kırşehir",
          code: "40",
        },
        {
          id: 178,
          name: "Kilis",
          code: "79",
        },
        {
          id: 140,
          name: "Kocaeli",
          code: "41",
        },
        {
          id: 141,
          name: "Konya",
          code: "42",
        },
        {
          id: 142,
          name: "Kütahya",
          code: "43",
        },
        {
          id: 143,
          name: "Malatya",
          code: "44",
        },
        {
          id: 144,
          name: "Manisa",
          code: "45",
        },
        {
          id: 146,
          name: "Mardin",
          code: "47",
        },
        {
          id: 132,
          name: "Mersin",
          code: "33",
        },
        {
          id: 147,
          name: "Muğla",
          code: "48",
        },
        {
          id: 148,
          name: "Muş",
          code: "49",
        },
        {
          id: 149,
          name: "Nevşehir",
          code: "50",
        },
        {
          id: 150,
          name: "Niğde",
          code: "51",
        },
        {
          id: 151,
          name: "Ordu",
          code: "52",
        },
        {
          id: 179,
          name: "Osmaniye",
          code: "80",
        },
        {
          id: 152,
          name: "Rize",
          code: "53",
        },
        {
          id: 153,
          name: "Sakarya",
          code: "54",
        },
        {
          id: 154,
          name: "Samsun",
          code: "55",
        },
        {
          id: 155,
          name: "Siirt",
          code: "56",
        },
        {
          id: 156,
          name: "Sinop",
          code: "57",
        },
        {
          id: 157,
          name: "Sivas",
          code: "58",
        },
        {
          id: 162,
          name: "Şanlıurfa",
          code: "63",
        },
        {
          id: 172,
          name: "Şırnak",
          code: "73",
        },
        {
          id: 158,
          name: "Tekirdağ",
          code: "59",
        },
        {
          id: 159,
          name: "Tokat",
          code: "60",
        },
        {
          id: 160,
          name: "Trabzon",
          code: "61",
        },
        {
          id: 161,
          name: "Tunceli",
          code: "62",
        },
        {
          id: 163,
          name: "Uşak",
          code: "64",
        },
        {
          id: 164,
          name: "Van",
          code: "65",
        },
        {
          id: 176,
          name: "Yalova",
          code: "77",
        },
        {
          id: 165,
          name: "Yozgat",
          code: "66",
        },
        {
          id: 166,
          name: "Zonguldak",
          code: "67",
        },
      ],
    ],
  },
];

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const turkeyCityCaptures: CapturedPages<Wire<typeof TrendyolLocationList>>[] =
  turkeyCityCapturesRaw;
