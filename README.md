# Amigo Secreto para o Natal (PostgreSQL Neon + Vercel)

Sistema web responsivo em **Python (Flask)** com banco **PostgreSQL Neon** pronto para deploy na **Vercel** — sem SQLite e sem WhatsApp.

## Como funciona
1. **Painel do Organizador (`/admin`):**
   - Entre com a senha configurada em `ADMIN_PIN` (padrao: `natal2026`).
   - Cadastre os participantes (um por vez ou em lote `Nome - Dica de presente`).
   - Clique em **Liberar Sorteio para Participantes**.
   - Acompanhe em tempo real quem ja rodou e quem ainda falta (sem revelar os pares).
2. **Tela do Participante (`/`):**
   - Cada pessoa acessa o link do site, seleciona seu nome e clica em **Rodar e Descobrir meu Amigo Secreto**.
   - A roleta anima e revela o sorteado.
   - O sorteio e salvo no **PostgreSQL Neon** com bloqueio transacional (`FOR UPDATE`): **cada participante so pode rodar 1 unica vez**, ninguem tira a si mesmo e nenhum nome se repete.

## Como publicar na Vercel com PostgreSQL Neon
1. Suba esta pasta para um repositorio no GitHub e importe na **Vercel**.
2. No painel do projeto na Vercel, va em **Storage > Connect Store > Neon (Postgres)** e conecte um banco Neon.
   - A Vercel injeta automaticamente `POSTGRES_URL` / `DATABASE_URL` nas variaveis de ambiente.
3. Em **Settings > Environment Variables**, adicione tambem:
   - `ADMIN_PIN`: senha do organizador (ex: `sua-senha-secreta`)
   - `SECRET_KEY`: chave aleatoria para sessoes Flask
4. Faca o deploy — as tabelas (`settings`, `participants`, `draws`) sao criadas automaticamente na primeira requisicao.

## Como rodar localmente
```bash
python -m venv .venv
# Windows: .venv\Scripts\activate
# Linux/macOS: source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env
# Edite o .env e cole sua DATABASE_URL do Neon
python app.py
```
Acesse `http://localhost:5000` (participantes) e `http://localhost:5000/admin` (organizador).
