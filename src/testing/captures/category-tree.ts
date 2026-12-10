// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolCategoryTree } from "../../catalog-schemas.ts";
import type { CapturedPages, Wire } from "./types.ts";

export const categoryTreeReads: Record<string, CapturedPages<Wire<typeof TrendyolCategoryTree>>[]> =
  {
    all: [
      {
        params: {},
        pages: [
          {
            categories: [
              {
                id: 368,
                name: "Aksesuar",
                parentId: null,
                subCategories: [
                  {
                    id: 387,
                    name: "Saat",
                    parentId: 368,
                    subCategories: [],
                  },
                  {
                    id: 394,
                    name: "Şapka",
                    parentId: 368,
                    subCategories: [],
                  },
                ],
              },
              {
                id: 2862,
                name: "Anne & Bebek & Çocuk",
                parentId: null,
                subCategories: [
                  {
                    id: 674,
                    name: "Çocuk Gereçleri",
                    parentId: 2862,
                    subCategories: [
                      {
                        id: 453,
                        name: "Bebek Banyo Aksesuarı",
                        parentId: 674,
                        subCategories: [],
                      },
                      {
                        id: 977,
                        name: "Bebek Arabası & Puset",
                        parentId: 674,
                        subCategories: [
                          {
                            id: 1808,
                            name: "3 Tekerlekli Bebek Bisikleti",
                            parentId: 977,
                            subCategories: [],
                          },
                          {
                            id: 1809,
                            name: "Baston Bebek Arabası",
                            parentId: 977,
                            subCategories: [],
                          },
                        ],
                      },
                    ],
                  },
                  {
                    id: 1010,
                    name: "Oyuncak",
                    parentId: 2862,
                    subCategories: [
                      {
                        id: 1011,
                        name: "Eğitici Oyuncak",
                        parentId: 1010,
                        subCategories: [],
                      },
                      {
                        id: 1012,
                        name: "Peluş Oyuncak",
                        parentId: 1010,
                        subCategories: [],
                      },
                    ],
                  },
                ],
              },
              {
                id: 403,
                name: "Ayakkabı",
                parentId: null,
                subCategories: [
                  {
                    id: 406,
                    name: "Bot & Çizme",
                    parentId: 403,
                    subCategories: [
                      {
                        id: 407,
                        name: "Bot & Bootie",
                        parentId: 406,
                        subCategories: [],
                      },
                      {
                        id: 408,
                        name: "Çizme",
                        parentId: 406,
                        subCategories: [],
                      },
                    ],
                  },
                  {
                    id: 417,
                    name: "Sandalet ve Terlik",
                    parentId: 403,
                    subCategories: [
                      {
                        id: 418,
                        name: "Sandalet",
                        parentId: 417,
                        subCategories: [],
                      },
                      {
                        id: 419,
                        name: "Terlik",
                        parentId: 417,
                        subCategories: [],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    byName: [
      {
        params: {
          name: "Saat",
        },
        pages: [
          {
            categories: [
              {
                id: 368,
                name: "Aksesuar",
                parentId: null,
                subCategories: [
                  {
                    id: 387,
                    name: "Saat",
                    parentId: 368,
                    subCategories: [],
                  },
                  {
                    id: 2872,
                    name: "Diğer Aksesuar",
                    parentId: 368,
                    subCategories: [
                      {
                        id: 3407,
                        name: "Saat Kordonu",
                        parentId: 2872,
                        subCategories: [],
                      },
                    ],
                  },
                ],
              },
              {
                id: 1071,
                name: "Elektronik",
                parentId: null,
                subCategories: [
                  {
                    id: 1215,
                    name: "Giyilebilir Teknoloji",
                    parentId: 1071,
                    subCategories: [
                      {
                        id: 1890,
                        name: "Akıllı Saat",
                        parentId: 1215,
                        subCategories: [],
                      },
                      {
                        id: 5251,
                        name: "Akıllı Çocuk Saati",
                        parentId: 1215,
                        subCategories: [],
                      },
                    ],
                  },
                  {
                    id: 4938,
                    name: "Elektronik Aksesuarlar",
                    parentId: 1071,
                    subCategories: [
                      {
                        id: 5494,
                        name: "Giyilebilir Teknoloji Aksesuarları",
                        parentId: 4938,
                        subCategories: [
                          {
                            id: 5496,
                            name: "Akıllı Saat Aksesuarları",
                            parentId: 5494,
                            subCategories: [
                              {
                                id: 3222,
                                name: "Akıllı Saat Kordon",
                                parentId: 5496,
                                subCategories: [],
                              },
                              {
                                id: 5497,
                                name: "Akıllı Saat Ekran Koruyucu",
                                parentId: 5496,
                                subCategories: [],
                              },
                            ],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
              {
                id: 758,
                name: "Ev & Mobilya",
                parentId: null,
                subCategories: [
                  {
                    id: 5417,
                    name: "Ev",
                    parentId: 758,
                    subCategories: [
                      {
                        id: 458,
                        name: "Ev Dekorasyon",
                        parentId: 5417,
                        subCategories: [
                          {
                            id: 840,
                            name: "Masa Saati",
                            parentId: 458,
                            subCategories: [],
                          },
                          {
                            id: 5448,
                            name: "Duvar Dekorasyonu",
                            parentId: 458,
                            subCategories: [
                              {
                                id: 2885,
                                name: "Duvar Saati",
                                parentId: 5448,
                                subCategories: [],
                              },
                            ],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    ae: [
      {
        params: {},
        headers: {
          storefrontcode: "AE",
        },
        pages: [
          {
            categories: [
              {
                id: 368,
                name: "Accessory",
                parentId: null,
                subCategories: [
                  {
                    id: 387,
                    name: "Watches",
                    parentId: 368,
                    subCategories: [],
                  },
                  {
                    id: 394,
                    name: "Hats",
                    parentId: 368,
                    subCategories: [],
                  },
                ],
              },
              {
                id: 2862,
                name: "Mother & Baby & Child",
                parentId: null,
                subCategories: [
                  {
                    id: 674,
                    name: "Child Supplies",
                    parentId: 2862,
                    subCategories: [
                      {
                        id: 453,
                        name: "Baby Bath Accessory",
                        parentId: 674,
                        subCategories: [],
                      },
                      {
                        id: 977,
                        name: "Stroller & Pushchair",
                        parentId: 674,
                        subCategories: [
                          {
                            id: 1808,
                            name: "3 Wheel Baby Bike",
                            parentId: 977,
                            subCategories: [],
                          },
                          {
                            id: 1809,
                            name: "Baby Cane Stroller",
                            parentId: 977,
                            subCategories: [],
                          },
                        ],
                      },
                    ],
                  },
                  {
                    id: 1010,
                    name: "Toys",
                    parentId: 2862,
                    subCategories: [
                      {
                        id: 1011,
                        name: "Educational Toys",
                        parentId: 1010,
                        subCategories: [],
                      },
                      {
                        id: 1012,
                        name: "Plush Toys",
                        parentId: 1010,
                        subCategories: [],
                      },
                    ],
                  },
                ],
              },
              {
                id: 403,
                name: "Shoes",
                parentId: null,
                subCategories: [
                  {
                    id: 406,
                    name: "Boots & Knee-High Boots",
                    parentId: 403,
                    subCategories: [
                      {
                        id: 407,
                        name: "Ankle Boots",
                        parentId: 406,
                        subCategories: [],
                      },
                      {
                        id: 408,
                        name: "Knee-High Boots",
                        parentId: 406,
                        subCategories: [],
                      },
                    ],
                  },
                  {
                    id: 417,
                    name: "Sandals and Slippers",
                    parentId: 403,
                    subCategories: [
                      {
                        id: 418,
                        name: "Sandals",
                        parentId: 417,
                        subCategories: [],
                      },
                      {
                        id: 419,
                        name: "Mules",
                        parentId: 417,
                        subCategories: [],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
