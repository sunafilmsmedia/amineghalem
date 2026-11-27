// Fonction serverless Netlify : va chercher la page Centris du courtier et en extrait
// les propriétés affichées, pour alimenter proprietes.html sans copier les données à la main.
// Fragile par nature (dépend du HTML de Centris) : si Centris change sa mise en page,
// cette fonction doit être mise à jour. En cas d'échec, elle renvoie ok:false et la page
// affiche un repli vers la fiche Centris du courtier.

const CENTRIS_URL = "https://www.centris.ca/fr/courtier-immobilier~el-amine-ghalem~re-max-alliance-inc.-saint-laurent/f0257";
const CENTRIS_BASE = "https://www.centris.ca";

function decodeEntities(str) {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&apos;/g, "'")
    .replace(/&#x([0-9A-Fa-f]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function extractListings(html) {
  const thumbRe = /<a class="property-thumbnail-summary-link" href="([^"]+)">\s*<img itemprop="image" src="([^"]+)" alt="([^"]+)"/g;
  const priceRe = /data-mlsnumber='(\d+)'>\s*<div class="price"[^>]*>\s*<meta itemprop="priceCurrency" content="([^"]+)" \/>\s*<meta itemprop="price" content="(\d+)" \/>\s*<span>([^<]+)<\/span>(\s*<span class="desc">\s*([^<]+?)\s*<\/span>)?/g;

  const prices = {};
  let m;
  while ((m = priceRe.exec(html)) !== null) {
    prices[m[1]] = {
      currency: m[2],
      amount: parseInt(m[3], 10),
      display: decodeEntities(m[4]).replace(/ /g, " "),
      suffix: m[6] ? decodeEntities(m[6]) : null,
    };
  }

  const listings = [];
  const seen = new Set();
  while ((m = thumbRe.exec(html)) !== null) {
    const href = m[1];
    const idMatch = href.match(/\/(\d+)$/);
    if (!idMatch) continue;
    const id = idMatch[1];
    if (seen.has(id)) continue;
    seen.add(id);

    const imageRaw = decodeEntities(m[2]);
    const altRaw = decodeEntities(m[3]);
    const alt = altRaw.replace(/\s*-\s*Centris\.ca\s*$/i, "").replace(new RegExp(`,?\\s*${id}\\s*$`), "").trim();

    const transactionMatch = alt.match(/ à (vendre|louer) /i);
    const transaction = transactionMatch ? transactionMatch[1].toLowerCase() : null;
    const typeLabel = transactionMatch ? alt.slice(0, transactionMatch.index).trim() : alt;
    const location = transactionMatch
      ? alt.slice(transactionMatch.index + transactionMatch[0].length).replace(/^à\s+/, "").trim()
      : alt;

    const price = prices[id] || null;

    listings.push({
      id,
      url: href.startsWith("http") ? href : CENTRIS_BASE + href,
      image: imageRaw.startsWith("http") ? imageRaw : "https:" + imageRaw,
      description: location,
      type: typeLabel,
      transaction,
      price: price
        ? {
            amount: price.amount,
            currency: price.currency,
            display: price.display + (price.suffix ? " " + price.suffix : ""),
            isRental: !!price.suffix,
          }
        : null,
    });
  }
  return listings;
}

exports.handler = async function () {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=600, s-maxage=600",
    "Access-Control-Allow-Origin": "*",
  };

  try {
    const res = await fetch(CENTRIS_URL, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
        "Accept-Language": "fr-CA,fr;q=0.9",
      },
    });

    if (!res.ok) {
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ ok: false, error: `Centris a répondu ${res.status}`, listings: [], fetchedAt: new Date().toISOString() }),
      };
    }

    const html = await res.text();
    const listings = extractListings(html);

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        ok: listings.length > 0,
        listings,
        brokerUrl: CENTRIS_URL,
        fetchedAt: new Date().toISOString(),
      }),
    };
  } catch (err) {
    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ ok: false, error: String(err), listings: [], fetchedAt: new Date().toISOString() }),
    };
  }
};
