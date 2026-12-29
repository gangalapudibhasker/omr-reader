# Google Sheet Live Sync + Auto Ranking సెటప్ గైడ్ (Free!)

ప్రతీ విద్యార్థి OMR షీట్ స్కాన్ చేసి **Save** చేసిన వెంటనే (ఇంటర్నెట్ ఉంటే ఆటోమేటిక్‌గా, లేకపోతే తర్వాత **"Sync Cloud"** నొక్కగానే) మీ **Google Sheet** లో:
- **Highest Score → Lowest Score** గా ఆటోమేటిక్ Sorting
- **Dense Ranking:** `1, 1, 2, 3, 4, 5...`
- **Awards:** `First Award`, `Second Award`, `Third Award`
- **Roll No, Student Name, Correct, Wrong, Blank, Score**
అన్నీ duplicate పడకుండా అప్‌డేట్ అవుతాయి!

---

## దశ 1: Google Sheet క్రియేట్ చేయండి
1. [sheets.new](https://sheets.new) ఓపెన్ చేసి దానికి పేరు పెట్టండి (ఉదా: **`Grade 10 Math OMR Results`**).

## దశ 2: Apps Script కోడ్ పేస్ట్ చేయండి
1. పై మెనూలో **`Extensions`** → **`Apps Script`** క్లిక్ చేయండి.
2. అక్కడ ఉన్న పాత కోడ్ మొత్తం తొలగించి, [google_apps_script.js](google_apps_script.js) లోని **మొత్తం కోడ్ కాపీ చేసి పేస్ట్** చేయండి.
3. **`Save` (Ctrl + S)** నొక్కండి.

## దశ 3: Web App గా Deploy చేయండి
1. కుడి పైభాగంలో **`Deploy`** → **`New deployment`** క్లిక్ చేయండి.
2. గేర్ ఐకాన్ (`Select type`) → **`Web app`** ఎంచుకోండి.
3. ఇలా సెట్ చేయండి:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
4. **`Deploy`** క్లిక్ చేయండి → అడిగితే **Authorize access** → మీ Gmail ఎంచుకుని → **Advanced** → **Go to ... (unsafe)** → **Allow** నొక్కండి.
5. వచ్చిన **`Web app URL`** (`https://script.google.com/macros/s/.../exec`) ను కాపీ చేసుకోండి.

## దశ 4: మొబైల్ యాప్‌లో పేస్ట్ చేయండి
1. **OMR Reader** యాప్ ఓపెన్ చేసి కుడి పైభాగంలో ఉన్న **Settings (⚙️)** ఐకాన్ నొక్కండి.
2. కాపీ చేసిన **Web App URL** ను పేస్ట్ చేయండి.
3. **"Save చేసిన వెంటనే Auto-Sync"** ఆన్ చేసి **`Save`** నొక్కండి.
4. ఇకపై మీరు 100 మందిని స్కాన్ చేసినా, Google Sheet లో **`Results`** ట్యాబ్ ఆటోమేటిక్‌గా **Rank (`1, 1, 2, 3...`)** & **First / Second / Third Award** లతో అప్‌డేట్ అవుతుంది!

## ముఖ్యమైన గమనిక
- కొత్త **`templates/omr_sheet_100mcq_a4.pdf` (TEMPLATE v2)** లో కుడి పైభాగంలో **3-digit Roll Number Bubbles (`000–999`)** ఉన్నాయి.
- పాత TEMPLATE v1 షీట్లతో కొత్త v2 APK వాడకూడదు — **TEMPLATE v2** ను **A4 100% scale** వద్ద ప్రింట్ చేయండి!
