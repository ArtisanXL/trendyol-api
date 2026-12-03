# Request bodies and personal data never appear in errors or logs

Write bodies carry customer addresses, identity numbers, invoice contents and webhook credentials, and errors get logged and pasted into issues. So errors and logs never include request bodies or personal data, and query values in `TrendyolApiError.url` are masked.
