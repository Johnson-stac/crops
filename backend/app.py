from __future__ import annotations

from io import StringIO
from pathlib import Path

import pandas as pd
from flask import Flask, jsonify, request
from statsmodels.tsa.arima.model import ARIMA

BASE_DIR = Path(__file__).resolve().parent
DATA_PATH = BASE_DIR / "data" / "wheat_history.csv"
SUPPORTED_MARKETS = ["Ahmednagar", "Pune", "Nagpur"]

app = Flask(__name__)


def load_seed_data() -> pd.DataFrame:
    frame = pd.read_csv(DATA_PATH, parse_dates=["Date"])
    return frame.sort_values(["Market", "Date"]).reset_index(drop=True)


def market_history(market: str) -> pd.DataFrame:
    frame = load_seed_data()
    history = frame.loc[frame["Market"] == market, ["Date", "Price"]].copy()
    if history.empty:
        raise ValueError(f"Unsupported market '{market}'.")
    return history.reset_index(drop=True)


def parse_uploaded_series(file_storage, market: str) -> tuple[pd.DataFrame | None, str | None, pd.DataFrame | None]:
    if file_storage is None or not file_storage.filename:
        return None, None, None

    content = file_storage.read().decode("utf-8-sig", errors="ignore")
    lines = content.splitlines()
    header_index = next(
        (
            index
            for index, line in enumerate(lines)
            if "Commodity Group" in line and "Commodity" in line
        ),
        None,
    )

    uploaded = pd.read_csv(StringIO(content), skiprows=header_index or 0)
    uploaded.columns = [str(column).strip() for column in uploaded.columns]

    if {"Date", "Price"}.issubset(uploaded.columns):
        series = uploaded[["Date", "Price"]].copy()
        series["Date"] = pd.to_datetime(series["Date"], dayfirst=True, errors="coerce")
        series["Price"] = pd.to_numeric(
            series["Price"].astype(str).str.replace(",", "", regex=False),
            errors="coerce",
        )
        series = series.dropna().sort_values("Date").reset_index(drop=True)

        if len(series) < 4:
            seed = market_history(market)
            series = (
                pd.concat([seed.tail(8), series], ignore_index=True)
                .drop_duplicates(subset=["Date"], keep="last")
                .sort_values("Date")
                .reset_index(drop=True)
            )
            return series, "Short weekly upload blended with seeded mandi history", series.tail(6)

        return series, "Uploaded weekly CSV", series.tail(6)

    if "Commodity" in uploaded.columns:
        wheat_rows = uploaded.loc[
            uploaded["Commodity"].astype(str).str.strip().str.casefold() == "wheat"
        ]
        if wheat_rows.empty:
            raise ValueError("Uploaded commodity report does not contain a Wheat row.")

        wheat_row = wheat_rows.iloc[0]
        price_points = []

        for column in uploaded.columns:
            if not str(column).startswith("Price on "):
                continue

            raw_value = str(wheat_row[column]).strip()
            if raw_value in {"", "-", "nan"}:
                continue

            parsed_date = pd.to_datetime(
                str(column).replace("Price on ", ""),
                dayfirst=True,
                errors="coerce",
            )
            if pd.isna(parsed_date):
                continue

            price_points.append(
                {
                    "Date": parsed_date,
                    "Price": float(raw_value.replace(",", "")),
                }
            )

        if not price_points:
            raise ValueError("Uploaded commodity report has no usable Wheat price values.")

        report_frame = pd.DataFrame(price_points).sort_values("Date").reset_index(drop=True)
        seed = market_history(market)
        combined = (
            pd.concat([seed, report_frame], ignore_index=True)
            .drop_duplicates(subset=["Date"], keep="last")
            .sort_values("Date")
            .reset_index(drop=True)
        )
        return combined, "Agmarknet Wheat report for Wheat prices", report_frame.tail(6)

    raise ValueError("Unsupported CSV format. Use a Date,Price file or a Wheat commodity report.")


def generate_forecast(history: pd.DataFrame, chart_history: pd.DataFrame | None = None) -> dict:
    values = history["Price"].astype(float)
    order = (1, 1, 1) if len(values) >= 8 else (1, 0, 0)

    try:
        fitted = ARIMA(values, order=order).fit()
        predicted_value = float(fitted.forecast(1).iloc[0])
    except Exception:
        deltas = values.diff().dropna()
        avg_delta = float(deltas.mean()) if not deltas.empty else 0.0
        predicted_value = float(values.iloc[-1] + avg_delta)
        order = ("fallback", "avg-delta", "1-step")

    current_price = float(values.iloc[-1])
    recent = (chart_history if chart_history is not None and not chart_history.empty else history.tail(6)).copy()

    return {
        "current_price": round(current_price, 2),
        "predicted_price": round(predicted_value, 2),
        "trend": "Rising" if predicted_value >= current_price else "Falling",
        "order": str(order),
        "observations": int(len(history)),
        "chart_basis": "Uploaded CSV prices" if chart_history is not None and not chart_history.empty else "Recent mandi history",
        "chart": {
            "labels": recent["Date"].dt.strftime("%d %b").tolist() + ["Next Week"],
            "actual": recent["Price"].round(2).tolist() + [None],
            "predicted": [None] * (len(recent) - 1)
            + [round(current_price, 2), round(predicted_value, 2)],
        },
    }


@app.get("/api/markets")
def markets():
    return jsonify({"markets": SUPPORTED_MARKETS})


@app.route("/api/forecast", methods=["GET", "POST"])
def forecast():
    market = (request.values.get("market") or "Ahmednagar").strip()
    if market not in SUPPORTED_MARKETS:
        return jsonify({"error": "Unsupported market selected."}), 400

    try:
        source = "Seeded historical mandi series"
        history = market_history(market)
        chart_history = None

        if request.method == "POST":
            uploaded_history, uploaded_source, uploaded_chart_history = parse_uploaded_series(
                request.files.get("file"),
                market,
            )
            if uploaded_history is not None:
                history = uploaded_history
                source = uploaded_source or source
                chart_history = uploaded_chart_history

        result = generate_forecast(history, chart_history=chart_history)
        result.update({"market": market, "model": "ARIMA", "source": source})
        return jsonify(result)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception as exc:
        return jsonify({"error": f"Forecast generation failed: {exc}"}), 500


if __name__ == "__main__":
    app.run(debug=True)
