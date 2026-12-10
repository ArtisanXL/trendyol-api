// Sanitized capture of Trendyol stage question responses (captured 2026-12-03 through a stage forwarder; the
// forwarder host is not recorded). Ids are pseudonymized, question and answer text, user names and customer
// ids are blanked ("X" / 0), links are redacted, product names are replaced, timestamps are shifted back by
// exactly 104 weeks and rounded down to the minute, and totalElements is rounded to tens. Statuses, field
// names and nesting are real. `UNANSWERED` is a status stage sends for older questions that the docs do not list.

import type { TrendyolQuestion, TrendyolQuestionPage } from "../../question-schemas.ts";
import type { CapturedPages, Wire } from "./types.ts";

const questionPageCapturesRaw = [
  {
    params: {
      status: "ANSWERED",
      page: 0,
      size: 3,
    },
    pages: [
      {
        content: [
          {
            answer: {
              id: 9001,
              creationDate: 1732863480000,
              text: "X",
            },
            answeredDateMessage: "X",
            creationDate: 1732855440000,
            customerId: 0,
            id: 9002,
            imageUrl: "https://example.invalid/redacted",
            productName: "Sample Product 1",
            public: true,
            showUserName: false,
            status: "ANSWERED",
            text: "X",
            userName: "X",
            webUrl: "https://example.invalid/redacted",
            productMainId: "9003",
            isInBasket: false,
            isInFavorite: false,
            isFollow: false,
            brandName: "Generic",
          },
          {
            answer: {
              id: 9004,
              creationDate: 1733160900000,
              text: "X",
            },
            answeredDateMessage: "X",
            creationDate: 1732895700000,
            customerId: 0,
            id: 9005,
            imageUrl: "https://example.invalid/redacted",
            productName: "Sample Product 1",
            public: false,
            showUserName: false,
            status: "ANSWERED",
            text: "X",
            userName: "X",
            webUrl: "https://example.invalid/redacted",
            productMainId: "9003",
            isInBasket: false,
            isInFavorite: false,
            isFollow: false,
            brandName: "Generic",
          },
          {
            answer: {
              id: 9006,
              creationDate: 1733160780000,
              text: "X",
            },
            answeredDateMessage: "X",
            creationDate: 1732895700000,
            customerId: 0,
            id: 9007,
            imageUrl: "https://example.invalid/redacted",
            productName: "Sample Product 1",
            public: false,
            showUserName: false,
            status: "ANSWERED",
            text: "X",
            userName: "X",
            webUrl: "https://example.invalid/redacted",
            productMainId: "9003",
            isInBasket: false,
            isInFavorite: false,
            isFollow: false,
            brandName: "Generic",
          },
        ],
        page: 0,
        size: 3,
        totalElements: 20,
        totalPages: 5,
      },
    ],
  },
  {
    params: {
      status: "UNANSWERED",
      page: 0,
      size: 3,
    },
    pages: [
      {
        content: [
          {
            creationDate: 1732895700000,
            customerId: 0,
            id: 9008,
            imageUrl: "https://example.invalid/redacted",
            productName: "Sample Product 1",
            public: false,
            showUserName: false,
            status: "UNANSWERED",
            text: "X",
            userName: "X",
            webUrl: "https://example.invalid/redacted",
            productMainId: "9003",
            isInBasket: false,
            isInFavorite: false,
            isFollow: false,
            brandName: "Generic",
          },
          {
            creationDate: 1732895700000,
            customerId: 0,
            id: 9009,
            imageUrl: "https://example.invalid/redacted",
            productName: "Sample Product 1",
            public: false,
            showUserName: false,
            status: "UNANSWERED",
            text: "X",
            userName: "X",
            webUrl: "https://example.invalid/redacted",
            productMainId: "9003",
            isInBasket: false,
            isInFavorite: false,
            isFollow: false,
            brandName: "Generic",
          },
          {
            creationDate: 1732895700000,
            customerId: 0,
            id: 9010,
            imageUrl: "https://example.invalid/redacted",
            productName: "Sample Product 1",
            public: false,
            showUserName: false,
            status: "UNANSWERED",
            text: "X",
            userName: "X",
            webUrl: "https://example.invalid/redacted",
            productMainId: "9003",
            isInBasket: false,
            isInFavorite: false,
            isFollow: false,
            brandName: "Generic",
          },
        ],
        page: 0,
        size: 3,
        totalElements: 40,
        totalPages: 15,
      },
    ],
  },
];

const questionByIdCaptureRaw = {
  params: {
    id: 9002,
  },
  pages: [
    {
      answer: {
        id: 9001,
        creationDate: 1732863480000,
        text: "X",
      },
      answeredDateMessage: "X",
      creationDate: 1732855440000,
      customerId: 0,
      id: 9002,
      imageUrl: "https://example.invalid/redacted",
      productName: "Sample Product 1",
      public: true,
      showUserName: false,
      status: "ANSWERED",
      text: "X",
      userName: "X",
      webUrl: "https://example.invalid/redacted",
      productMainId: "9003",
      isInBasket: false,
      isInFavorite: false,
      isFollow: false,
      brandName: "Generic",
    },
  ],
};

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const questionPageCaptures: CapturedPages<
  Wire<typeof TrendyolQuestionPage>,
  { status: string; page: number; size: number }
>[] = questionPageCapturesRaw;
export const questionByIdCapture: CapturedPages<
  Wire<typeof TrendyolQuestion>,
  { id: number }
> = questionByIdCaptureRaw;
