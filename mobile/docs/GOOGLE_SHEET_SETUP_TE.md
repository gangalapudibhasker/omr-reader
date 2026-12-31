# Google Sheet Live Sync + Auto Ranking సెటప్ గైడ్ (`gangalapudi.bhasker@gmail.com`)

మీ **`gangalapudi.bhasker@gmail.com`** ఖాతాలో **`Grade 10 Math OMR Results`** Google Sheet ఇప్పటికే క్రియేట్ చేసి ఫార్మాట్ చేశాను! ✅

👉 **[Grade 10 Math OMR Results Google Sheet ఓపెన్ చేయండి](https://docs.google.com/spreadsheets/d/1I1N4J9AcJ_WtQw4J-hM___B3GazGvT2NysodKz1MtcQ/edit)**

ఇక మిగిలింది కేవలం **2 నిమిషాల** Apps Script Deploy మాత్రమే:

---

## దశ 1: Apps Script కోడ్ పేస్ట్ చేయండి
1. పై లింక్‌లో మీ **`Grade 10 Math OMR Results`** Sheet ఓపెన్ చేయండి.
2. పై మెనూలో **`Extensions`** → **`Apps Script`** క్లిక్ చేయండి.
3. అక్కడ ఉన్న పాత కోడ్ మొత్తం తొలగించి, [google_apps_script.js](google_apps_script.js) లోని **మొత్తం కోడ్ కాపీ చేసి పేస్ట్** చేయండి.
4. **`Save` (Ctrl + S)** నొక్కండి.

## దశ 2: Web App గా Deploy చేయండి
1. కుడి పైభాగంలో **`Deploy`** → **`New deployment`** క్లిక్ చేయండి.
2. గేర్ ఐకాన్ (`Select type`) → **`Web app`** ఎంచుకోండి.
3. ఇలా సెట్ చేయండి:
   - **Execute as:** `Me (gangalapudi.bhasker@gmail.com)`
   - **Who has access:** `Anyone`
4. **`Deploy`** క్లిక్ చేయండి → అడిగితే **Authorize access** → `gangalapudi.bhasker@gmail.com` ఎంచుకుని → **Advanced** → **Go to ... (unsafe)** → **Allow** నొక్కండి.
5. వచ్చిన **`Web app URL`** (`https://script.google.com/macros/s/.../exec`) ను కాపీ చేసుకోండి.

## దశ 3: మొబైల్ యాప్‌లో పేస్ట్ చేయండి
1. కొత్త APK ఇన్‌స్టాల్ చేసి **OMR Reader** ఓపెన్ చేయండి.
2. కుడి పైభాగంలో ఉన్న **Settings (⚙️)** ఐకాన్ నొక్కండి.
3. కాపీ చేసిన **Web App URL** ను పేస్ట్ చేసి, **"Save చేసిన వెంటనే Auto-Sync"** ఆన్ చేసి **`Save`** నొక్కండి.
4. ఇకపై మీరు 100 మందిని స్కాన్ చేసినా, Google Sheet లో **`Results`** ట్యాబ్ ఆటోమేటిక్‌గా **Highest → Lowest**, **Dense Rank (`1, 1, 2, 3...`)**, మరియు **`First Award / Second Award / Third Award`** తో అప్‌డేట్ అవుతుంది!
