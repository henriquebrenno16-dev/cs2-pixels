# 🎯 CS2 Pixels · Lineups Mobile (Pool Ativa 2026)

App mobile-first (PWA) de pixels de granadas e execuções táticas de **Counter-Strike 2**, feito para consultar em 2 segundos durante o freeze-time no celular ou navegador.

## ✨ O que tem no app

- **7 mapas da Pool Ativa 2026:** **Anubis, Ancient, Mirage, Inferno, Dust2, Nuke (Upper + Lower) e Cache**
- **192 pixels verificados** (Smokes, Flashes, Mollies e HEs — TR e CT, incluindo **30 granadas oficiais da FURIA no PGL Major Singapore 2026** com `setpos` exato das demos + **14 combos de smokes de 1 canto só**) com vídeos do YouTube em loop automático
- **47 Playbook Execs** (incluindo **5 Execs oficiais 🏆 FURIA Major** em Cache, Dust2, Ancient, Inferno e Mirage) com prévia numerada das trajetórias no radar + call pronta de IGL
- **8 radares oficiais 1024×1024** extraídos direto do CS2
- **Modo offline / PWA:** pode instalar na tela inicial do celular (iOS/Android)
- **Personalização por dispositivo:** favoritos, novos pixels personalizados e geração da `treino_granadas.cfg` direto no navegador

## 🚀 Rodar localmente (opcional)

Requer [uv](https://docs.astral.sh/uv/) (ou Python 3.11+):

```bash
uv run --python 3.12 python server.py
```

Depois abra `http://localhost:8085` (ou escaneie o QR Code para abrir no celular na mesma rede Wi-Fi).

## 📦 Build estático & Deploy automático (GitHub Pages)

Qualquer push na branch `main` roda automaticamente o workflow `.github/workflows/pages.yml`, que executa `python3 build_dist.py` e publica a pasta `dist/` no **GitHub Pages**.
