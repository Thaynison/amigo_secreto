# Amigo Secreto para o Natal (PostgreSQL Neon + Vercel)

Sistema web responsivo em **Python (Flask)** com banco **PostgreSQL Neon** pronto para deploy na **Vercel**.

## Funcionalidades
- **Painel do Organizador (`/admin`):** cadastro individual/lote, liberacao/reset do sorteio e secao exclusiva **"4. Resultado do Sorteio (Apenas Admin)"** com botao de mostrar/ocultar quem tirou quem.
- **Tela do Participante (`/`):** selecao do nome + roleta animada. Cada pessoa so pode rodar 1 unica vez (bloqueio transacional `FOR UPDATE` no PostgreSQL Neon).

## Como rodar localmente
```bash
python -m venv .venv
# Windows: .venv\Scripts\activate
# Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Cole sua DATABASE_URL do Neon no .env
python app.py
```
