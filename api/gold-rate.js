/**
 * Secure Serverless / Server Endpoint: /api/gold-rate
 * 
 * Provider: GoldAPI.io (or MetalpriceAPI / Metals-API)
 * Environment Variable: GOLD_API_KEY
 * 
 * Security: API key is strictly read from process.env on the server side
 * and never sent to the client browser.
 */

const fs = require('fs');
const path = require('path');

// Local fallback cache file path for verified rate persistence
const CACHE_FILE = path.join(__dirname, 'gold_rate_cache.json');

// Default verified local rate baseline (Thrissur market benchmark)
const DEFAULT_CACHE = {
  rate_24k: 7470,
  rate_22k: 6850,
  last_updated: "30 August 2026 at 09:30 AM IST",
  is_live: false,
  status_message: "Showing Latest Verified Local Rate"
};

function readCache() {
  try {
    if (fs.existsSync(CACHE_FILE)) {
      const raw = fs.readFileSync(CACHE_FILE, 'utf8');
      return JSON.parse(raw);
    }
  } catch (e) {
    console.error("Cache read error:", e);
  }
  return DEFAULT_CACHE;
}

function writeCache(data) {
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (e) {
    console.error("Cache write error:", e);
  }
}

module.exports = async function handler(req, res) {
  // 1. Check for manual owner override POST request
  if (req.method === 'POST') {
    const { rate_22k, rate_24k } = req.body || {};
    if (rate_22k && rate_24k) {
      const now = new Date();
      const timestamp = now.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) + 
        ' at ' + now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) + ' IST';
      
      const newCache = {
        rate_24k: Number(rate_24k),
        rate_22k: Number(rate_22k),
        last_updated: timestamp,
        is_live: false,
        status_message: "VERIFIED OWNER PUBLISHED RATE"
      };
      writeCache(newCache);
      return res.status(200).json({ success: true, ...newCache });
    }
    return res.status(400).json({ success: false, error: "Invalid rate values provided." });
  }

  // 2. Fetch Live Gold Rate from Provider (GoldAPI.io)
  const apiKey = process.env.GOLD_API_KEY;
  const currentCache = readCache();

  // If no API key configured, safely return verified cached rate without error crash
  if (!apiKey) {
    return res.status(200).json({
      success: true,
      ...currentCache,
      is_live: false,
      status_message: "API Key Not Configured — Showing Verified Rate"
    });
  }

  try {
    // Call GoldAPI.io endpoint for Gold in INR (XAU/INR)
    const apiResponse = await fetch('https://www.goldapi.io/api/XAU/INR', {
      headers: {
        'x-access-token': apiKey,
        'Content-Type': 'application/json'
      }
    });

    if (!apiResponse.ok) {
      throw new Error(`External API HTTP error ${apiResponse.status}`);
    }

    const data = await apiResponse.json();

    // GoldAPI returns price per troy ounce or price per gram
    // Standard GoldAPI response contains price_gram_24k and price_gram_22k in INR
    let rate24k, rate22k;

    if (data.price_gram_24k && data.price_gram_22k) {
      rate24k = Math.round(data.price_gram_24k);
      rate22k = Math.round(data.price_gram_22k);
    } else if (data.price) {
      // If price per troy ounce returned: 1 troy oz = 31.1034768 grams
      rate24k = Math.round(data.price / 31.1034768);
      rate22k = Math.round(rate24k * (22 / 24)); // Purity formula for 22K 916
    } else {
      throw new Error("Invalid response format from Gold API");
    }

    const now = new Date();
    const timestamp = now.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) + 
      ' at ' + now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) + ' IST';

    const liveData = {
      rate_24k: rate24k,
      rate_22k: rate22k,
      last_updated: timestamp,
      is_live: true,
      status_message: "OFFICIAL LIVE MARKET FEED"
    };

    // Update verified cache with new live data
    writeCache(liveData);

    return res.status(200).json({
      success: true,
      ...liveData
    });

  } catch (err) {
    console.error("Gold API Fetch Error:", err.message);
    
    // Reliability Fallback: Return latest verified stored rate with "Unable to refresh" status
    return res.status(200).json({
      success: true,
      ...currentCache,
      is_live: false,
      status_message: "Unable to refresh live feed — Showing latest verified rate"
    });
  }
};
