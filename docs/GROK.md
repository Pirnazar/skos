# Работа над SKOS в Grok

1. Примите приглашение в приватный репозиторий [Pirnazar/skos](https://github.com/Pirnazar/skos).
2. Клонируйте репозиторий, создайте ветку и запустите [Grok Build](https://docs.x.ai/build/overview)
   в папке проекта.

   ```bash
   git clone https://github.com/Pirnazar/skos.git
   cd skos
   git switch -c redesign/storefront
   grok
   ```

3. Например, начните с запроса «Прочитай AGENTS.md и обнови главную страницу SKOS.
   Проверь изменения командой `npm run check` из папки `frontend`».
4. Проверьте изменения, отправьте ветку в GitHub и откройте pull request в `main`.
   После успешных проверок нажмите **Merge**. GitHub развернёт эту версию на
   [skos.store](https://skos.store). Статус виден в [Actions](https://github.com/Pirnazar/skos/actions).

Для локального просмотра витрины установите Node.js 22 и выполните
`npm ci` и `npm run dev -- -p 3100` из папки `frontend`.
Откройте `http://localhost:3100`. Админка и работа с реальными товарами требуют запуска backend.
