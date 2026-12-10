// The main entry. Every export here is deliberate and pinned by `test/index.exports.test.ts` (ADR-0012): a
// value is public only if a caller needs it to build a valid request or interpret a response, and a type only
// if it appears in the signature of a public value. Everything else is internal.

export { DEFAULT_BASE_URL, STAGE_BASE_URL } from "./base-urls.ts";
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
  TrendyolAttributeValuePage,
  TrendyolBrand,
  TrendyolBrandPage,
  TrendyolCargoProvider,
  TrendyolCategory,
  TrendyolCategoryAttributes,
} from "./catalog-schemas.ts";
export type {
  TrendyolClaimIssueReason,
  TrendyolClaimItemAudit,
  TrendyolCompensationTicket,
  TrendyolCompensationTicketPage,
} from "./claim-extras-schemas.ts";
export type { TrendyolCreatedClaim } from "./claim-write-schemas.ts";
export type {
  ClaimsApi,
  ClaimsQuery,
  CompensationTicketsQuery,
  CreateClaimInput,
  CreateClaimIssueInput,
  CreateClaimItem,
} from "./claims.ts";
export {
  CLAIM_ISSUE_DESCRIPTION_MAX_LENGTH,
  CLAIM_ISSUE_FILE_MAX_BYTES,
  CLAIMS_MAX_SIZE,
  COMPENSATION_TICKETS_MAX_SIZE,
} from "./claims.ts";
export type {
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
} from "./errors.ts";
export type {
  FinanceApi,
  FinancialQuery,
  OtherFinancialQuery,
  OtherFinancialTransactionSubType,
  OtherFinancialTransactionType,
  SettlementTransactionType,
} from "./finance.ts";
export { FINANCE_MAX_WINDOW_DAYS } from "./finance.ts";
export type {
  TrendyolCargoInvoiceItem,
  TrendyolCargoInvoicePage,
  TrendyolFinancialPage,
  TrendyolFinancialTransaction,
  TrendyolPaymentOrder,
  TrendyolPaymentOrderPage,
} from "./finance-schemas.ts";
export type {
  DeleteInvoiceLinkInput,
  InvoicesApi,
  SendInvoiceLinkInput,
  UploadInvoiceFileInput,
} from "./invoices.ts";
export { INVOICE_FILE_MAX_BYTES, INVOICE_NUMBER_PATTERN } from "./invoices.ts";
export type { LocationApi } from "./location.ts";
export type {
  TrendyolCountry,
  TrendyolLocalizedLocation,
  TrendyolLocation,
  TrendyolNeighborhood,
} from "./location-schemas.ts";
export type {
  TrendyolClaim,
  TrendyolClaimPage,
  TrendyolOrderLine,
  TrendyolOrderPackage,
  TrendyolOrderStreamPage,
} from "./order-schemas.ts";
export type { TrendyolSplitResult } from "./order-split-schemas.ts";
export type { TrendyolCommonLabel } from "./order-write-schemas.ts";
export type {
  AlternativeDeliveryInput,
  BoxInfoInput,
  CancelPackageItemInput,
  CargoProviderCode,
  CreateCommonLabelInput,
  LaborCost,
  LineId,
  OrderStreamQuery,
  OrdersApi,
  PackageLineQuantity,
  SplitByQuantityInput,
  SplitByQuantityLines,
  SplitByQuantityPackages,
  UnsuppliedReasonId,
  UpdatePackageStatusInput,
} from "./orders.ts";
export {
  CARGO_PROVIDER_CODES,
  DIGITAL_CODE_MAX_LENGTH,
  DIGITAL_CODE_MIN_LENGTH,
  ORDER_STREAM_MAX_SIZE,
  ORDER_STREAM_MAX_WINDOW_DAYS,
  UNSUPPLIED_REASON_IDS,
} from "./orders.ts";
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
  CreateProductItem,
  ProductAttribute,
  ProductDeliveryOption,
  ProductImage,
  TrendyolUpdateAudit,
  TrendyolUpdateAuditPage,
  TrendyolUpdateAuditRejectReason,
  TrendyolUpdateAuditUpdate,
  UpdateContentItem,
  UpdateDeliveryInfoItem,
  UpdateUnapprovedProductItem,
  UpdateVariantItem,
} from "./product-create-schemas.ts";
export {
  PRODUCT_BARCODE_MAX_LENGTH,
  PRODUCT_IMAGES_MAX,
  PRODUCT_TITLE_MAX_LENGTH,
  PRODUCT_WRITE_MAX_ITEMS,
} from "./product-create-schemas.ts";
export type {
  ArchiveItem,
  BarcodeItem,
  TrendyolCreatedBrand,
} from "./product-housekeeping-schemas.ts";
export {
  ARCHIVE_PRODUCTS_MAX_ITEMS,
  BRAND_IMAGES_MAX,
  DELETE_PRODUCTS_MAX_ITEMS,
  UNLOCK_PRODUCTS_MAX_ITEMS,
} from "./product-housekeeping-schemas.ts";
export type {
  TrendyolBatchAccepted,
  TrendyolBatchItem,
  TrendyolBatchResult,
  TrendyolBuyboxInfo,
} from "./product-write-schemas.ts";
export type {
  CreateBrandInput,
  CreateBrandOptions,
  PriceAndInventoryItem,
  ProductsApi,
  UpdateAuditsOptions,
  WaitForBatchOptions,
} from "./products.ts";
export { PRICE_INVENTORY_MAX_QUANTITY } from "./products.ts";
export type { TrendyolQuestion, TrendyolQuestionPage } from "./question-schemas.ts";
export type { QuestionsApi, QuestionsQuery } from "./questions.ts";
export { ANSWER_MAX_LENGTH, ANSWER_MIN_LENGTH, QUESTIONS_MAX_SIZE } from "./questions.ts";
export type {
  EndpointPacing,
  PacingGroup,
  PacingOptions,
  PacingSpec,
  PacingTier,
  RateLimit,
} from "./rate-limit.ts";
export { ENDPOINT_PACING } from "./rate-limit.ts";
export type {
  TrendyolContent,
  TrendyolContentPage,
  TrendyolInventoryItem,
  TrendyolInventoryPage,
  TrendyolInventoryVariant,
  TrendyolProductBase,
  TrendyolUnapprovedContent,
  TrendyolUnapprovedContentPage,
  TrendyolUnapprovedVariant,
  TrendyolVariant,
} from "./schemas.ts";
export type { SellerAddressesOptions, SellerApi } from "./seller.ts";
export type {
  TrendyolSellerAddress,
  TrendyolSellerAddresses,
  TrendyolWebhook,
} from "./seller-schemas.ts";
export type { TrendyolWebhookCreated } from "./webhook-schemas.ts";
export type {
  WebhookAuthenticationType,
  WebhookInput,
  WebhookSubscribedStatus,
  WebhooksApi,
  WebhookUpdateInput,
} from "./webhooks.ts";
export { WEBHOOK_AUTHENTICATION_TYPES } from "./webhooks.ts";
