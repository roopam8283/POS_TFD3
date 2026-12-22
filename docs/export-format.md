# Export format

Exports are zip files built with the system `zip` command. Money is integer paise. Timestamps are UTC ISO-8601. The date range is inclusive of both calendar dates in `Asia/Kolkata`.

There is no guest table in this step, and no shift or day-end tables, so those files are not written.

## manifest.json

- `softwareVersion`
- `schemaVersion`
- `exportedAt`
- `outlet` (`id`, `code`, `name`)
- `range` (`from`, `to` as `YYYY-MM-DD`)
- `files`: `name`, `records`, `sha256` of the UTF-8 file bytes

## CSV

UTF-8, one header row, stable column order. A field that contains a comma, quote, or newline is quoted, and quotes inside it are doubled.

### sales.csv

`bill_id`, `bill_number`, `bill_status`, `created_at`, `subtotal_paise`, `discount_paise`, `tax_paise`, `rounding_paise`, `total_paise`, `tax_breakup`, `line_id`, `item_name`, `quantity`, `unit_price_paise`, `tax_rate_bps`

One row per bill line. `tax_breakup` is a JSON string.

### payments.csv

`id`, `bill_id`, `order_id`, `method`, `amount_paise`, `reference`, `tendered_paise`, `change_paise`, `created_at`

### refunds.csv

`id`, `bill_id`, `amount_paise`, `reason`, `created_at`

### menu_items.csv

`id`, `name`, `category_name`, `price_paise`, `tax_rate_bps`, `kitchen_station`, `is_active`, `is_sold_out`, `created_at`

## JSON

The same records as a JSON array in `sales.json`, `payments.json`, `refunds.json`, or `menu_items.json`. `tax_breakup` stays an object.
