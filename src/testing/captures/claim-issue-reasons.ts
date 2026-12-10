// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolClaimIssueReasons } from "../../claim-extras-schemas.ts";
import type { CapturedPages, Wire } from "./types.ts";

const claimIssueReasonCapturesRaw = [
  {
    params: {},
    pages: [
      [
        {
          id: 401,
          name: "İade edilen ürün veya adedi eksik",
        },
        {
          id: 201,
          name: "Satılan üründen tamamen farklı bir ürün (yanlış) iade edildi",
        },
        {
          id: 51,
          name: "Ürün olağan dışı kullanılmış ve/veya müşteri kaynaklı hasar görmüş",
        },
        {
          id: 151,
          name: "İade edilen ürünün parçası / aksesuarı eksik",
        },
        {
          id: 1651,
          name: "İade paketi tarafıma teslim edilmedi",
        },
        {
          id: 451,
          name: "Ürünü analize alacağım",
        },
        {
          id: 1801,
          name: "Üretim kaynaklı sorun bulunmadı",
        },
        {
          id: 1851,
          name: "Ürün değişimi yapıldı",
        },
        {
          id: 1901,
          name: "Ürün tamiratı gerçekleştirildi",
        },
        {
          id: 1951,
          name: "Kurumsal iade faturası iletilmedi veya hatalı",
        },
        {
          id: 2051,
          name: "Ürünün koruyucu ambalajı (hijyen bandı, mühür, paket) açılmış",
        },
        {
          id: 2101,
          name: "Sipariş sorusundan gelen değişim talebi (müşterinin talebi yoksa kullanılmamalı)",
        },
        {
          id: 2077,
          name: 'Ürün iade edilemeyen "Kişiselleştirilmiş (Özel Üretim)" statüsündedir',
        },
        {
          id: 2078,
          name: "Gelen üründe herhangi bir kusur yok. Müşteri memnuniyeti için iadeyi kabul etmek istiyorum",
        },
        {
          id: 2079,
          name: "Ürünü doğru ve sağlam gönderdim. İade edilen ürün eksik, hasarlı veya farklı bir ürün olarak ulaştı",
        },
      ],
    ],
  },
];

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const claimIssueReasonCaptures: CapturedPages<Wire<typeof TrendyolClaimIssueReasons>>[] =
  claimIssueReasonCapturesRaw;
