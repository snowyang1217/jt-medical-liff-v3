# Odoo server action helpers. UserError is supplied by Odoo. Private catalog data is not part of this repository.
def hospital_rows(raw, hospital):
    target = hospital.strip().replace("臺", "台")
    rows = []
    seen = []
    if not target or not raw:
        raise UserError("無法讀取報價，請聯絡內勤。")
    for line in raw.splitlines():
        if not line.strip():
            continue
        name, code, label, unit, price = line.split("|")
        if name != target:
            continue
        if label in seen or not code.isdigit() or not unit or not label:
            raise UserError("報價資料重複或不完整，請聯絡內勤。")
        seen.append(label)
        cents = int(price) * 100 if price else None
        if cents is not None and cents <= 0:
            raise UserError("單價異常，請聯絡內勤。")
        rows.append({"key": "quote:" + code, "label": label, "unit": unit, "cents": cents})
    return rows


def check_hospital_quote(rows, key, quantity, unit_price, amount):
    matches = [row for row in rows if row["key"] == key]
    if len(matches) != 1:
        raise UserError("本院報價已變更，請重新選擇。")
    item = matches[0]
    if not item["cents"]:
        if unit_price is not None or amount is not None:
            raise UserError("待確認品項不可填入金額。")
        return item["label"], None, None
    price = item["cents"] / 100
    total = int(item["cents"] * quantity + 0.5) / 100
    if total <= 0 or unit_price != price or amount != total:
        raise UserError("報價或數量已變更，請重新選擇。")
    return item["label"], price, total


def quoted_performance(rows, payload):
    # The model is a reporting dimension, never a price key.
    model = payload.get("modelCode")
    if not isinstance(model, str) or not model.strip() or len(model) > 80:
        raise UserError("請選擇或輸入型號。")
    quantity = payload.get("quantity")
    if isinstance(quantity, bool) or not isinstance(quantity, (float, int)) or not 0 < quantity < 10**15:
        raise UserError("請確認數量。")
    label, price, amount = check_hospital_quote(
        rows, payload.get("quoteKey"), quantity, payload.get("unitPrice"), payload.get("amount")
    )
    return {"item": label, "modelCode": model.strip(), "unitPrice": price,
            "amount": amount, "pending": price is None}
