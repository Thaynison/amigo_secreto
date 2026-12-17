# Amigo Secreto para o Natal (PostgreSQL Neon + Vercel + PIN Individual)

Sistema web responsivo em **Python (Flask)** com **PostgreSQL Neon**, acesso por **PIN individual** e aba administrativa para cadastro de informacoes especificas de cada participante.

## Como funciona
- **Painel do Organizador (`/admin`):**
  - **Participantes & PINs:** cadastra os nomes, gera automaticamente um **PIN de 6 digitos** unico no Neon para cada pessoa (com botao de copiar e gerar novo PIN) e libera/reseta o sorteio.
  - **Informacoes das Pessoas:** aba dedicada para informar sugestoes de presente, tamanhos, cores/estilos favoritos, restricoes/o que nao gosta e observacoes extras de cada pessoa (editavel mesmo apos o sorteio).
  - **Resultado (Admin):** visualizacao protegida de quem tirou quem.
  - **Configuracoes:** nome do evento, valor sugerido e data da troca.
- **Tela do Participante (`/`):**
  - A pessoa acessa usando o proprio **PIN**.
  - Na primeira vez (com sorteio liberado), roda a roleta (acao unica travada com `FOR UPDATE` no PostgreSQL).
  - Em todos os acessos seguintes com o PIN, entra direto no perfil e consulta quem tirou junto com todas as informacoes cadastradas pelo admin.

## Migracao automatica no Neon
Ao subir esta versao, o `app.py` adiciona automaticamente as novas colunas (`access_pin`, `sizes`, `favorites`, `dislikes`, `notes`) na tabela `participants` e gera PINs para nomes que ja estavam cadastrados.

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
