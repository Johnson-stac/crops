import { useMemo, useState } from 'react'
import './App.css'

const MARKETS = ['Ahmednagar', 'Pune', 'Nagpur']

function formatPrice(value) {
  return `₹ ${Number(value ?? 0).toFixed(2)}`
}

function PriceChart({ labels, actualData, predictedData }) {
  const width = 860
  const height = 320
  const padding = 32

  const validValues = [...actualData, ...predictedData].filter(
    (value) => typeof value === 'number' && Number.isFinite(value),
  )

  const chartData = useMemo(() => {
    if (!validValues.length) {
      return { actualPoints: '', predictedPoints: '', rows: [] }
    }

    const min = Math.min(...validValues)
    const max = Math.max(...validValues)
    const range = Math.max(max - min, 1)
    const stepX = (width - padding * 2) / Math.max(labels.length - 1, 1)

    const toY = (value) =>
      height - padding - ((value - min) / range) * (height - padding * 2)

    const actualPoints = actualData
      .map((value, index) =>
        typeof value === 'number'
          ? `${padding + index * stepX},${toY(value)}`
          : null,
      )
      .filter(Boolean)
      .join(' ')

    const predictedPoints = predictedData
      .map((value, index) =>
        typeof value === 'number'
          ? `${padding + index * stepX},${toY(value)}`
          : null,
      )
      .filter(Boolean)
      .join(' ')

    const rows = labels.map((label, index) => ({
      label,
      x: padding + index * stepX,
    }))

    return { actualPoints, predictedPoints, rows }
  }, [actualData, height, labels, predictedData, validValues, width])

  if (!labels.length) {
    return <div className="chart-empty">Load a market to view the forecast chart.</div>
  }

  return (
    <div className="chart-shell">
      <svg
        className="chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Wheat price history and next-week forecast"
      >
        <rect x="0" y="0" width={width} height={height} rx="22" />
        <polyline
          className="chart-line actual"
          fill="none"
          points={chartData.actualPoints}
        />
        <polyline
          className="chart-line predicted"
          fill="none"
          points={chartData.predictedPoints}
        />

        {chartData.rows.map((row) => (
          <g key={row.label}>
            <line
              className="chart-grid"
              x1={row.x}
              y1={padding - 8}
              x2={row.x}
              y2={height - padding + 8}
            />
            <text className="chart-label" x={row.x} y={height - 6} textAnchor="middle">
              {row.label}
            </text>
          </g>
        ))}
      </svg>

      <div className="legend">
        <span>
          <i className="swatch actual"></i>
          Actual Price
        </span>
        <span>
          <i className="swatch predicted"></i>
          Predicted Price
        </span>
      </div>
    </div>
  )
}

function App() {
  const [selectedMarket, setSelectedMarket] = useState('Ahmednagar')
  const [file, setFile] = useState(null)
  const [forecast, setForecast] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function fetchForecast({
    market = selectedMarket,
    uploadFile = file,
  } = {}) {
    if (!uploadFile) {
      setForecast(null)
      setError('Upload a CSV file first, then load the forecast for the selected district.')
      return
    }

    setLoading(true)
    setError('')

    try {
      const formData = new FormData()
      formData.append('market', market)
      formData.append('file', uploadFile)

      const response = await fetch('/api/forecast', {
        method: 'POST',
        body: formData,
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Unable to load forecast.')
      }

      setForecast(data)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }

  const chartLabels = forecast?.chart?.labels ?? []
  const actualData = forecast?.chart?.actual ?? []
  const predictedData = forecast?.chart?.predicted ?? []

  return (
    <main className="app-shell">
      <section className="hero-panel">
        <div className="hero-copy">
          <p className="eyebrow">Indian Agriculture Price Forecasting</p>
          <h1>Wheat Price Forecast for Maharashtra Mandis</h1>
          <p className="hero-text">
            React frontend, Python forecasting API, and ARIMA-based next-week price
            prediction using seeded mandi history plus optional CSV uploads.
          </p>
        </div>

        <div className="hero-stats">
          <div>
            <span>Crop</span>
            <strong>Wheat</strong>
          </div>
          <div>
            <span>Mandis</span>
            <strong>Ahmednagar, Pune, Nagpur</strong>
          </div>
          <div>
            <span>Model</span>
            <strong>{forecast?.model || 'ARIMA'}</strong>
          </div>
        </div>
      </section>

      <section className="controls-panel">
        <div className="field">
          <label htmlFor="market">Select Market (Mandi)</label>
          <select
            id="market"
            value={selectedMarket}
            onChange={(event) => {
              setSelectedMarket(event.target.value)
              setForecast(null)
              if (file) {
                setError('District changed. Click "Load Forecast" to calculate prices for the selected district.')
              }
            }}
          >
            {MARKETS.map((market) => (
              <option key={market} value={market}>
                {market}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="fileInput">Upload Weekly Data (CSV)</label>
          <input
            id="fileInput"
            type="file"
            accept=".csv"
            onChange={(event) => {
              const nextFile = event.target.files?.[0] ?? null
              setFile(nextFile)
              setForecast(null)
              setError(
                nextFile
                  ? 'CSV uploaded. Click "Load Forecast" to calculate prices for the selected district.'
                  : '',
              )
            }}
          />
        </div>

        <div className="actions">
          <button
            className="primary"
            onClick={() => fetchForecast()}
            disabled={loading || !file}
          >
            {loading ? 'Loading...' : 'Load Forecast'}
          </button>
        </div>
      </section>

      {error ? <div className="alert">{error}</div> : null}

      <section className="cards">
        <article className="card">
          <h2>Current Price</h2>
          <p>{formatPrice(forecast?.current_price)}</p>
        </article>
        <article className="card">
          <h2>Next Week Prediction</h2>
          <p>{formatPrice(forecast?.predicted_price)}</p>
        </article>
        <article className="card">
          <h2>Trend</h2>
          <p>{forecast?.trend || '--'}</p>
        </article>
      </section>

      <section className="insights-grid">
        <article className="info-panel">
          <h3>Forecast Notes</h3>
          <ul>
            <li>Selected mandi: {selectedMarket}</li>
            <li>Source: {forecast?.source || 'Awaiting uploaded CSV'}</li>
            <li>Observations used: {forecast?.observations ?? 0}</li>
            <li>Model order: {forecast?.order || '(1,1,1)'}</li>
            <li>Chart basis: {forecast?.chart_basis || 'Uploaded CSV prices'}</li>
          </ul>
        </article>

        <article className="info-panel">
          <h3>How It Works</h3>
          <ul>
            <li>No price is shown until a CSV is uploaded.</li>
            <li>Select the district first, then upload the CSV, then click `Load Forecast`.</li>
            <li>The graph and cards update only after the uploaded file is processed.</li>
          </ul>
        </article>
      </section>

      <section className="chart-panel">
        <div className="panel-header">
          <div>
            <p className="eyebrow">Price Movement</p>
            <h2>Recent History + Next Week Forecast</h2>
          </div>
          <span className="market-pill">{selectedMarket}</span>
        </div>

        <PriceChart
          labels={chartLabels}
          actualData={actualData}
          predictedData={predictedData}
        />
      </section>
    </main>
  )
}

export default App
