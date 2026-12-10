// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolCountryList } from "../../location-schemas.ts";
import type { CapturedPages, Wire } from "./types.ts";

const countryCapturesRaw = [
  {
    params: {},
    pages: [
      [
        {
          id: 12158708,
          code: "AF",
          name: "Afghanistan",
        },
        {
          id: 12158692,
          code: "AX",
          name: "Åland",
        },
        {
          id: 12158694,
          code: "AL",
          name: "Albania",
        },
        {
          id: 12158785,
          code: "DZ",
          name: "Algeria",
        },
        {
          id: 12158867,
          code: "AS",
          name: "American Samoa",
        },
        {
          id: 12158790,
          code: "AD",
          name: "Andorra",
        },
        {
          id: 12158800,
          code: "AO",
          name: "Angola",
        },
        {
          id: 12158822,
          code: "AI",
          name: "Anguilla",
        },
        {
          id: 12158870,
          code: "AQ",
          name: "Antarctica",
        },
        {
          id: 12158826,
          code: "AG",
          name: "Antigua and Barbuda",
        },
        {
          id: 12158849,
          code: "AR",
          name: "Argentina",
        },
        {
          id: 12158668,
          code: "AM",
          name: "Armenia",
        },
        {
          id: 12158829,
          code: "AW",
          name: "Aruba",
        },
        {
          id: 12158746,
          code: "AU",
          name: "Australia",
        },
        {
          id: 2782113,
          code: "AT",
          name: "Austria",
        },
        {
          id: 587116,
          code: "AZ",
          name: "Azərbaycan",
        },
        {
          id: 12158820,
          code: "BS",
          name: "Bahamas",
        },
        {
          id: 12158680,
          code: "BH",
          name: "Bahrain",
        },
        {
          id: 12158710,
          code: "BD",
          name: "Bangladesh",
        },
        {
          id: 12158804,
          code: "BB",
          name: "Barbados",
        },
        {
          id: 12158691,
          code: "BY",
          name: "Belarus",
        },
        {
          id: 2802361,
          code: "BE",
          name: "Belgium",
        },
        {
          id: 12158838,
          code: "BZ",
          name: "Belize",
        },
        {
          id: 12158772,
          code: "BJ",
          name: "Benin",
        },
        {
          id: 12158821,
          code: "BM",
          name: "Bermuda",
        },
        {
          id: 12158714,
          code: "BT",
          name: "Bhutan",
        },
        {
          id: 12158851,
          code: "BO",
          name: "Bolivia",
        },
        {
          id: 12158873,
          code: "BQ",
          name: "Bonaire, Sint Eustatius, and Saba",
        },
        {
          id: 12158799,
          code: "BA",
          name: "Bosnia and Herzegovina",
        },
        {
          id: 12158700,
          code: "BW",
          name: "Botswana",
        },
        {
          id: 12158803,
          code: "BV",
          name: "Bouvet Island",
        },
        {
          id: 12158813,
          code: "BR",
          name: "Brazil",
        },
        {
          id: 12158717,
          code: "IO",
          name: "British Indian Ocean Territory",
        },
        {
          id: 12158830,
          code: "VG",
          name: "British Virgin Islands",
        },
        {
          id: 12158736,
          code: "BN",
          name: "Brunei",
        },
        {
          id: 732800,
          code: "BG",
          name: "Bulgaria",
        },
        {
          id: 12158768,
          code: "BF",
          name: "Burkina Faso",
        },
        {
          id: 12158687,
          code: "BI",
          name: "Burundi",
        },
        {
          id: 12158805,
          code: "CV",
          name: "Cabo Verde",
        },
        {
          id: 12158738,
          code: "KH",
          name: "Cambodia",
        },
        {
          id: 12158760,
          code: "CM",
          name: "Cameroon",
        },
        {
          id: 6251999,
          code: "CA",
          name: "Canada",
        },
        {
          id: 12158837,
          code: "KY",
          name: "Cayman Islands",
        },
        {
          id: 12158673,
          code: "CF",
          name: "Central African Republic",
        },
        {
          id: 12165040,
          code: "XC",
          name: "Ceuta",
        },
        {
          id: 12158779,
          code: "TD",
          name: "Chad",
        },
        {
          id: 12158850,
          code: "CL",
          name: "Chile",
        },
        {
          id: 12158734,
          code: "CN",
          name: "China",
        },
        {
          id: 12158747,
          code: "CX",
          name: "Christmas Island",
        },
        {
          id: 12158725,
          code: "CC",
          name: "Cocos [Keeling] Islands",
        },
        {
          id: 12158846,
          code: "CO",
          name: "Colombia",
        },
        {
          id: 12158697,
          code: "KM",
          name: "Comoros",
        },
        {
          id: 12158762,
          code: "CG",
          name: "Congo Republic",
        },
        {
          id: 12158743,
          code: "CK",
          name: "Cook Islands",
        },
        {
          id: 12158843,
          code: "CR",
          name: "Costa Rica",
        },
        {
          id: 3202326,
          code: "HR",
          name: "Croatia",
        },
        {
          id: 12158818,
          code: "CU",
          name: "Cuba",
        },
        {
          id: 12158872,
          code: "CW",
          name: "Curaçao",
        },
        {
          id: 12158665,
          code: "CY",
          name: "Cyprus",
        },
        {
          id: 3077311,
          code: "CZ",
          name: "Czechia",
        },
        {
          id: 2623032,
          code: "DK",
          name: "Denmark",
        },
        {
          id: 12158671,
          code: "DJ",
          name: "Djibouti",
        },
        {
          id: 12158825,
          code: "DM",
          name: "Dominica",
        },
        {
          id: 12158817,
          code: "DO",
          name: "Dominican Republic",
        },
        {
          id: 12158670,
          code: "CD",
          name: "DR Congo",
        },
        {
          id: 12158744,
          code: "TL",
          name: "East Timor",
        },
        {
          id: 12158845,
          code: "EC",
          name: "Ecuador",
        },
        {
          id: 12158685,
          code: "EG",
          name: "Egypt",
        },
        {
          id: 12158839,
          code: "SV",
          name: "El Salvador",
        },
        {
          id: 12158766,
          code: "GQ",
          name: "Equatorial Guinea",
        },
        {
          id: 12158684,
          code: "ER",
          name: "Eritrea",
        },
        {
          id: 453733,
          code: "EE",
          name: "Estonia",
        },
        {
          id: 12158702,
          code: "SZ",
          name: "Eswatini",
        },
        {
          id: 12158683,
          code: "ET",
          name: "Ethiopia",
        },
        {
          id: 12158814,
          code: "FK",
          name: "Falkland Islands",
        },
        {
          id: 12158786,
          code: "FO",
          name: "Faroe Islands",
        },
        {
          id: 12158749,
          code: "FM",
          name: "Federated States of Micronesia",
        },
        {
          id: 12158758,
          code: "FJ",
          name: "Fiji",
        },
        {
          id: 660013,
          code: "FI",
          name: "Finland",
        },
        {
          id: 3017382,
          code: "FR",
          name: "France",
        },
        {
          id: 12158807,
          code: "GF",
          name: "French Guiana",
        },
        {
          id: 12158854,
          code: "PF",
          name: "French Polynesia",
        },
        {
          id: 12158723,
          code: "TF",
          name: "French Southern Territories",
        },
        {
          id: 12158773,
          code: "GA",
          name: "Gabon",
        },
        {
          id: 12158777,
          code: "GM",
          name: "Gambia",
        },
        {
          id: 12158689,
          code: "GE",
          name: "Georgia",
        },
        {
          id: 12166996,
          code: "DE",
          name: "Germany",
        },
        {
          id: 12158765,
          code: "GH",
          name: "Ghana",
        },
        {
          id: 12158776,
          code: "GI",
          name: "Gibraltar",
        },
        {
          id: 390903,
          code: "GR",
          name: "Greece",
        },
        {
          id: 12158810,
          code: "GL",
          name: "Greenland",
        },
        {
          id: 12158836,
          code: "GD",
          name: "Grenada",
        },
        {
          id: 12158835,
          code: "GP",
          name: "Guadeloupe",
        },
        {
          id: 12158863,
          code: "GU",
          name: "Guam",
        },
        {
          id: 12158840,
          code: "GT",
          name: "Guatemala",
        },
        {
          id: 12158794,
          code: "GG",
          name: "Guernsey",
        },
        {
          id: 12158778,
          code: "GN",
          name: "Guinea",
        },
        {
          id: 12158770,
          code: "GW",
          name: "Guinea-Bissau",
        },
        {
          id: 12158806,
          code: "GY",
          name: "Guyana",
        },
        {
          id: 12158848,
          code: "HT",
          name: "Haiti",
        },
        {
          id: 12158675,
          code: "JO",
          name: "Hashemite Kingdom of Jordan",
        },
        {
          id: 12158724,
          code: "HM",
          name: "Heard Island and McDonald Islands",
        },
        {
          id: 12158841,
          code: "HN",
          name: "Honduras",
        },
        {
          id: 12158735,
          code: "HK",
          name: "Hong Kong",
        },
        {
          id: 719819,
          code: "HU",
          name: "Hungary",
        },
        {
          id: 12158787,
          code: "IS",
          name: "Iceland",
        },
        {
          id: 12158715,
          code: "IN",
          name: "India",
        },
        {
          id: 12158729,
          code: "ID",
          name: "Indonesia",
        },
        {
          id: 12158664,
          code: "IR",
          name: "Iran",
        },
        {
          id: 12158663,
          code: "IQ",
          name: "Iraq",
        },
        {
          id: 2963597,
          code: "IE",
          name: "Ireland",
        },
        {
          id: 12158793,
          code: "IM",
          name: "Isle of Man",
        },
        {
          id: 12158681,
          code: "IL",
          name: "Israel",
        },
        {
          id: 3175395,
          code: "IT",
          name: "Italy",
        },
        {
          id: 12158764,
          code: "CI",
          name: "Ivory Coast",
        },
        {
          id: 12158816,
          code: "JM",
          name: "Jamaica",
        },
        {
          id: 12158740,
          code: "JP",
          name: "Japan",
        },
        {
          id: 12158792,
          code: "JE",
          name: "Jersey",
        },
        {
          id: 12158721,
          code: "KZ",
          name: "Kazakhstan",
        },
        {
          id: 12158669,
          code: "KE",
          name: "Kenya",
        },
        {
          id: 12284714,
          code: "KK",
          name: "Kıbrıs",
        },
        {
          id: 12284713,
          code: "KKTC",
          name: "Kıbrıs",
        },
        {
          id: 12158856,
          code: "KI",
          name: "Kiribati",
        },
        {
          id: 12306895,
          code: "RKS",
          name: "Kosova",
        },
        {
          id: 12158677,
          code: "KW",
          name: "Kuwait",
        },
        {
          id: 12158722,
          code: "KG",
          name: "Kyrgyzstan",
        },
        {
          id: 12158730,
          code: "LA",
          name: "Laos",
        },
        {
          id: 458258,
          code: "LV",
          name: "Latvia",
        },
        {
          id: 12158676,
          code: "LB",
          name: "Lebanon",
        },
        {
          id: 12158699,
          code: "LS",
          name: "Lesotho",
        },
        {
          id: 12158763,
          code: "LR",
          name: "Liberia",
        },
        {
          id: 12158759,
          code: "LY",
          name: "Libya",
        },
        {
          id: 12158791,
          code: "LI",
          name: "Liechtenstein",
        },
        {
          id: 2960313,
          code: "LU",
          name: "Luxembourg",
        },
        {
          id: 12158737,
          code: "MO",
          name: "Macao",
        },
        {
          id: 12158707,
          code: "MG",
          name: "Madagascar",
        },
        {
          id: 12158698,
          code: "MW",
          name: "Malawi",
        },
        {
          id: 12158733,
          code: "MY",
          name: "Malaysia",
        },
        {
          id: 12158716,
          code: "MV",
          name: "Maldives",
        },
        {
          id: 12158781,
          code: "ML",
          name: "Mali",
        },
        {
          id: 2562770,
          code: "MT",
          name: "Malta",
        },
        {
          id: 12158748,
          code: "MH",
          name: "Marshall Islands",
        },
        {
          id: 12158819,
          code: "MQ",
          name: "Martinique",
        },
        {
          id: 12158771,
          code: "MR",
          name: "Mauritania",
        },
        {
          id: 12158701,
          code: "MU",
          name: "Mauritius",
        },
        {
          id: 12158705,
          code: "YT",
          name: "Mayotte",
        },
        {
          id: 12165041,
          code: "XL",
          name: "Melilla",
        },
        {
          id: 12158853,
          code: "MX",
          name: "Mexico",
        },
        {
          id: 12158789,
          code: "MC",
          name: "Monaco",
        },
        {
          id: 12158745,
          code: "MN",
          name: "Mongolia",
        },
        {
          id: 12158798,
          code: "ME",
          name: "Montenegro",
        },
        {
          id: 12158832,
          code: "MS",
          name: "Montserrat",
        },
        {
          id: 12158784,
          code: "MA",
          name: "Morocco",
        },
        {
          id: 12158706,
          code: "MZ",
          name: "Mozambique",
        },
        {
          id: 12158719,
          code: "MM",
          name: "Myanmar",
        },
        {
          id: 12158801,
          code: "NA",
          name: "Namibia",
        },
        {
          id: 12158753,
          code: "NR",
          name: "Nauru",
        },
        {
          id: 12158718,
          code: "NP",
          name: "Nepal",
        },
        {
          id: 2750405,
          code: "NL",
          name: "Netherlands",
        },
        {
          id: 12165039,
          code: "AN",
          name: "Netherlands Antilles",
        },
        {
          id: 12158755,
          code: "NC",
          name: "New Caledonia",
        },
        {
          id: 12158757,
          code: "NZ",
          name: "New Zealand",
        },
        {
          id: 12158842,
          code: "NI",
          name: "Nicaragua",
        },
        {
          id: 12158780,
          code: "NE",
          name: "Niger",
        },
        {
          id: 12158767,
          code: "NG",
          name: "Nigeria",
        },
        {
          id: 12158861,
          code: "NU",
          name: "Niue",
        },
        {
          id: 12158756,
          code: "NF",
          name: "Norfolk Island",
        },
        {
          id: 12158862,
          code: "MP",
          name: "Northern Mariana Islands",
        },
        {
          id: 12158741,
          code: "KP",
          name: "North Korea",
        },
        {
          id: 12158693,
          code: "MK",
          name: "North Macedonia",
        },
        {
          id: 12158795,
          code: "NO",
          name: "Norway",
        },
        {
          id: 12158678,
          code: "OM",
          name: "Oman",
        },
        {
          id: 12158709,
          code: "PK",
          name: "Pakistan",
        },
        {
          id: 12158726,
          code: "PW",
          name: "Palau",
        },
        {
          id: 12158868,
          code: "PS",
          name: "Palestine",
        },
        {
          id: 12158847,
          code: "PA",
          name: "Panama",
        },
        {
          id: 12158750,
          code: "PG",
          name: "Papua New Guinea",
        },
        {
          id: 12158811,
          code: "PY",
          name: "Paraguay",
        },
        {
          id: 12158852,
          code: "PE",
          name: "Peru",
        },
        {
          id: 12158732,
          code: "PH",
          name: "Philippines",
        },
        {
          id: 12158855,
          code: "PN",
          name: "Pitcairn Islands",
        },
        {
          id: 798544,
          code: "PL",
          name: "Poland",
        },
        {
          id: 2264397,
          code: "PT",
          name: "Portugal",
        },
        {
          id: 12158864,
          code: "PR",
          name: "Puerto Rico",
        },
        {
          id: 12158679,
          code: "QA",
          name: "Qatar",
        },
        {
          id: 597427,
          code: "LT",
          name: "Republic of Lithuania",
        },
        {
          id: 12158690,
          code: "MD",
          name: "Republic of Moldova",
        },
        {
          id: 12158703,
          code: "RE",
          name: "Réunion",
        },
        {
          id: 798549,
          code: "RO",
          name: "Romania",
        },
        {
          id: 2017370,
          code: "RU",
          name: "Russia",
        },
        {
          id: 12158660,
          code: "RW",
          name: "Rwanda",
        },
        {
          id: 12158834,
          code: "BL",
          name: "Saint Barthélemy",
        },
        {
          id: 12158802,
          code: "SH",
          name: "Saint Helena",
        },
        {
          id: 12158827,
          code: "LC",
          name: "Saint Lucia",
        },
        {
          id: 12158833,
          code: "MF",
          name: "Saint Martin",
        },
        {
          id: 12158809,
          code: "PM",
          name: "Saint Pierre and Miquelon",
        },
        {
          id: 12158831,
          code: "VC",
          name: "Saint Vincent and the Grenadines",
        },
        {
          id: 12158860,
          code: "WS",
          name: "Samoa",
        },
        {
          id: 12158797,
          code: "SM",
          name: "San Marino",
        },
        {
          id: 12158775,
          code: "ST",
          name: "São Tomé and Príncipe",
        },
        {
          id: 102358,
          code: "SA",
          name: "Saudi Arabia",
        },
        {
          id: 12158761,
          code: "SN",
          name: "Senegal",
        },
        {
          id: 12158869,
          code: "RS",
          name: "Serbia",
        },
        {
          id: 12158674,
          code: "SC",
          name: "Seychelles",
        },
        {
          id: 12158774,
          code: "SL",
          name: "Sierra Leone",
        },
        {
          id: 12158742,
          code: "SG",
          name: "Singapore",
        },
        {
          id: 12158871,
          code: "SX",
          name: "Sint Maarten",
        },
        {
          id: 3057568,
          code: "SK",
          name: "Slovakia",
        },
        {
          id: 3190538,
          code: "SI",
          name: "Slovenia",
        },
        {
          id: 12158751,
          code: "SB",
          name: "Solomon Islands",
        },
        {
          id: 12158661,
          code: "SO",
          name: "Somalia",
        },
        {
          id: 12158704,
          code: "ZA",
          name: "South Africa",
        },
        {
          id: 12158815,
          code: "GS",
          name: "South Georgia and the South Sandwich Islands",
        },
        {
          id: 12158739,
          code: "KR",
          name: "South Korea",
        },
        {
          id: 12158874,
          code: "SS",
          name: "South Sudan",
        },
        {
          id: 2510769,
          code: "ES",
          name: "Spain",
        },
        {
          id: 12158713,
          code: "LK",
          name: "Sri Lanka",
        },
        {
          id: 12158824,
          code: "KN",
          name: "St Kitts and Nevis",
        },
        {
          id: 12158686,
          code: "SD",
          name: "Sudan",
        },
        {
          id: 12158808,
          code: "SR",
          name: "Suriname",
        },
        {
          id: 12158688,
          code: "SJ",
          name: "Svalbard and Jan Mayen",
        },
        {
          id: 2661886,
          code: "SE",
          name: "Sweden",
        },
        {
          id: 12158788,
          code: "CH",
          name: "Switzerland",
        },
        {
          id: 12158667,
          code: "SY",
          name: "Syria",
        },
        {
          id: 12158731,
          code: "TW",
          name: "Taiwan",
        },
        {
          id: 12158712,
          code: "TJ",
          name: "Tajikistan",
        },
        {
          id: 12158666,
          code: "TZ",
          name: "Tanzania",
        },
        {
          id: 12158728,
          code: "TH",
          name: "Thailand",
        },
        {
          id: 12158769,
          code: "TG",
          name: "Togo",
        },
        {
          id: 12158857,
          code: "TK",
          name: "Tokelau",
        },
        {
          id: 12158858,
          code: "TO",
          name: "Tonga",
        },
        {
          id: 12158823,
          code: "TT",
          name: "Trinidad and Tobago",
        },
        {
          id: 12158783,
          code: "TN",
          name: "Tunisia",
        },
        {
          id: 12158682,
          code: "TR",
          name: "Turkey",
        },
        {
          id: 12158711,
          code: "TM",
          name: "Turkmenistan",
        },
        {
          id: 12158828,
          code: "TC",
          name: "Turks and Caicos Islands",
        },
        {
          id: 12158752,
          code: "TV",
          name: "Tuvalu",
        },
        {
          id: 12158672,
          code: "UG",
          name: "Uganda",
        },
        {
          id: 690791,
          code: "UA",
          name: "Ukraine",
        },
        {
          id: 290557,
          code: "AE",
          name: "United Arab Emirates",
        },
        {
          id: 2635167,
          code: "GB",
          name: "United Kingdom",
        },
        {
          id: 6252001,
          code: "US",
          name: "United States",
        },
        {
          id: 12158812,
          code: "UY",
          name: "Uruguay",
        },
        {
          id: 12158866,
          code: "UM",
          name: "U.S. Minor Outlying Islands",
        },
        {
          id: 12158865,
          code: "VI",
          name: "U.S. Virgin Islands",
        },
        {
          id: 12158720,
          code: "UZ",
          name: "Uzbekistan",
        },
        {
          id: 12158754,
          code: "VU",
          name: "Vanuatu",
        },
        {
          id: 12158796,
          code: "VA",
          name: "Vatican City",
        },
        {
          id: 12158844,
          code: "VE",
          name: "Venezuela",
        },
        {
          id: 12158727,
          code: "VN",
          name: "Vietnam",
        },
        {
          id: 12158859,
          code: "WF",
          name: "Wallis and Futuna",
        },
        {
          id: 12158782,
          code: "EH",
          name: "Western Sahara",
        },
        {
          id: 12158662,
          code: "YE",
          name: "Yemen",
        },
        {
          id: 12158696,
          code: "ZM",
          name: "Zambia",
        },
        {
          id: 12158695,
          code: "ZW",
          name: "Zimbabwe",
        },
      ],
    ],
  },
];

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const countryCaptures: CapturedPages<Wire<typeof TrendyolCountryList>>[] =
  countryCapturesRaw;
