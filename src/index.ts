// The main entry. Every export here is deliberate and pinned by `test/index.exports.test.ts` (ADR-0012): a
// value is public only if a caller needs it to build a valid request or interpret a response, and a type only
// if it appears in the signature of a public value. Everything else is internal.

export { DEFAULT_BASE_URL, STAGE_BASE_URL } from "./base-urls.ts";
export type {
  TrendyolBatchAccepted,
  TrendyolBatchItem,
  TrendyolBatchResult,
} from "./batch-schemas.ts";
export type {
  CallOptions,
  ProductWriteOptions,
  WriteCallOptions,
  WriteOptions,
} from "./call-options.ts";
export type {
  CatalogApi,
  CatalogOptions,
  CategoryAttributesOptions,
  CategoryTreeOptions,
} from "./catalog.ts";
export { ATTRIBUTE_VALUES_MAX_SIZE, BRANDS_MAX_SIZE } from "./catalog.ts";
export type {
  CreateBrandInput,
  TrendyolAttributeValuePage,
  TrendyolBrand,
  TrendyolBrandPage,
  TrendyolCargoProvider,
  TrendyolCategory,
  TrendyolCategoryAttributes,
  TrendyolCreatedBrand,
} from "./catalog-schemas.ts";
export { BRAND_IMAGES_MAX } from "./catalog-schemas.ts";
export type {
  ClaimsQuery,
  CompensationTicketsQuery,
  CreateClaimInput,
  CreateClaimIssueInput,
  CreateClaimItem,
  TrendyolClaim,
  TrendyolClaimIssueReason,
  TrendyolClaimItemAudit,
  TrendyolClaimPage,
  TrendyolCompensationTicket,
  TrendyolCompensationTicketPage,
  TrendyolCreatedClaim,
} from "./claim-schemas.ts";
export {
  CLAIM_ISSUE_DESCRIPTION_MAX_LENGTH,
  CLAIM_ISSUE_FILE_MAX_BYTES,
} from "./claim-schemas.ts";
export type { ClaimsApi } from "./claims.ts";
export { CLAIMS_MAX_SIZE, COMPENSATION_TICKETS_MAX_SIZE } from "./claims.ts";
export type {
  ForgivenField,
  HttpMethod,
  QueryValue,
  RequestOptions,
  TrendyolClientOptions,
} from "./client.ts";
export { TrendyolClient } from "./client.ts";
export type { Clock } from "./clock.ts";
export { orderDateToUtc } from "./dates.ts";
export type { TrendyolErrorCode } from "./errors.ts";
export {
  TrendyolApiError,
  TrendyolConfigError,
  TrendyolError,
  TrendyolForbiddenError,
  TrendyolMalformedResponseError,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRedirectError,
  TrendyolRequestError,
  TrendyolResponseTooLargeError,
  TrendyolTimeoutError,
  TrendyolUnauthorizedError,
  writeOutcome,
} from "./errors.ts";
export type { FinanceApi } from "./finance.ts";
export type {
  FinancialQuery,
  OtherFinancialQuery,
  OtherFinancialTransactionSubType,
  OtherFinancialTransactionType,
  SettlementTransactionType,
  TrendyolCargoInvoiceItem,
  TrendyolCargoInvoicePage,
  TrendyolFinancialPage,
  TrendyolFinancialTransaction,
  TrendyolPaymentOrder,
  TrendyolPaymentOrderPage,
} from "./finance-schemas.ts";
export { FINANCE_MAX_WINDOW_DAYS } from "./finance-schemas.ts";
export type {
  DeleteInvoiceLinkInput,
  SendInvoiceLinkInput,
  UploadInvoiceFileInput,
} from "./invoice-schemas.ts";
export { INVOICE_FILE_MAX_BYTES, INVOICE_NUMBER_PATTERN } from "./invoice-schemas.ts";
export type { InvoicesApi } from "./invoices.ts";
export type { LocationApi } from "./location.ts";
export type {
  TrendyolCountry,
  TrendyolLocalizedLocation,
  TrendyolLocation,
  TrendyolNeighborhood,
} from "./location-schemas.ts";
export type {
  AlternativeDeliveryInput,
  BoxInfoInput,
  CancelPackageItemInput,
  CargoProviderCode,
  CreateCommonLabelInput,
  LaborCost,
  LineId,
  OrderStreamQuery,
  PackageLineQuantity,
  SplitByQuantityInput,
  SplitByQuantityLines,
  SplitByQuantityPackages,
  TrendyolCommonLabel,
  TrendyolOrderLine,
  TrendyolOrderPackage,
  TrendyolOrderStreamPage,
  TrendyolSplitResult,
  UnsuppliedReasonId,
  UpdatePackageStatusInput,
} from "./order-schemas.ts";
export {
  CARGO_PROVIDER_CODES,
  DIGITAL_CODE_MAX_LENGTH,
  DIGITAL_CODE_MIN_LENGTH,
  ORDER_STREAM_MAX_SIZE,
  ORDER_STREAM_MAX_WINDOW_DAYS,
  UNSUPPLIED_REASON_IDS,
} from "./order-schemas.ts";
export type { OrdersApi } from "./orders.ts";
export type {
  IterateOptions,
  PageCursor,
  PageRequest,
  PageResult,
  StreamIterateOptions,
  StreamResult,
} from "./pagination.ts";
export { MAX_PAGE_SIZE, PAGE_TOKEN_THRESHOLD } from "./pagination.ts";
export type {
  ArchiveItem,
  BarcodeItem,
  CreateProductItem,
  PriceAndInventoryItem,
  ProductAttribute,
  ProductDeliveryOption,
  ProductImage,
  TrendyolBuyboxInfo,
  TrendyolContent,
  TrendyolContentPage,
  TrendyolInventoryItem,
  TrendyolInventoryPage,
  TrendyolInventoryVariant,
  TrendyolProductBase,
  TrendyolUnapprovedContent,
  TrendyolUnapprovedContentPage,
  TrendyolUnapprovedVariant,
  TrendyolUpdateAudit,
  TrendyolUpdateAuditPage,
  TrendyolUpdateAuditRejectReason,
  TrendyolUpdateAuditUpdate,
  TrendyolVariant,
  UpdateContentItem,
  UpdateDeliveryInfoItem,
  UpdateUnapprovedProductItem,
  UpdateVariantItem,
} from "./product-schemas.ts";
export {
  ARCHIVE_PRODUCTS_MAX_ITEMS,
  DELETE_PRODUCTS_MAX_ITEMS,
  PRICE_INVENTORY_MAX_QUANTITY,
  PRODUCT_BARCODE_MAX_LENGTH,
  PRODUCT_IMAGES_MAX,
  PRODUCT_TITLE_MAX_LENGTH,
  PRODUCT_WRITE_MAX_ITEMS,
  UNLOCK_PRODUCTS_MAX_ITEMS,
} from "./product-schemas.ts";
export type {
  CreateBrandOptions,
  ProductsApi,
  UpdateAuditsOptions,
  WaitForBatchOptions,
} from "./products.ts";
export type {
  QuestionsQuery,
  TrendyolQuestion,
  TrendyolQuestionPage,
} from "./question-schemas.ts";
export { ANSWER_MAX_LENGTH, ANSWER_MIN_LENGTH } from "./question-schemas.ts";
export type { QuestionsApi } from "./questions.ts";
export { QUESTIONS_MAX_SIZE } from "./questions.ts";
export type {
  EndpointPacing,
  PacingGroup,
  PacingOptions,
  PacingSpec,
  PacingTier,
  RateLimit,
} from "./rate-limit.ts";
export { ENDPOINT_PACING } from "./rate-limit.ts";
export type { SellerAddressesOptions, SellerApi } from "./seller.ts";
export type { TrendyolSellerAddress, TrendyolSellerAddresses } from "./seller-schemas.ts";
export type {
  TrendyolWebhook,
  TrendyolWebhookCreated,
  WebhookAuthenticationType,
  WebhookInput,
  WebhookSubscribedStatus,
  WebhookUpdateInput,
} from "./webhook-schemas.ts";
export { WEBHOOK_AUTHENTICATION_TYPES } from "./webhook-schemas.ts";
export type { WebhooksApi } from "./webhooks.ts";
