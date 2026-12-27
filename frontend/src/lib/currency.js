const CURRENCY_META = {
  INR: { symbol: "₹", locale: "en-IN" },
  USD: { symbol: "$", locale: "en-US" },
  EUR: { symbol: "€", locale: "en-IE" },
  GBP: { symbol: "£", locale: "en-GB" },
};

export function formatCurrency(value, currency = "INR") {
  const num = Number(value || 0);
  const code = String(currency || "INR").toUpperCase();
  const meta = CURRENCY_META[code];
  if (meta) {
    return `${meta.symbol}${num.toLocaleString(meta.locale)}`;
  }
  return `${code} ${num.toLocaleString("en-IN")}`;
}
