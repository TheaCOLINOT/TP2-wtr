# TP2-wtr

https://github.com/TheaCOLINOT/TP2-wtr


Une petite application pour suivre qui est présent dans les salles d'un salon de conférences et faire des sondages en direct.

## Démarrer


```bash
docker compose up --build -d
```

- Le site : http://localhost:3000
- La page animateur : http://localhost:3000/animator.html
- L'arrêt : `docker compose down`

En local, le mot de passe animateur par défaut est `local-development-token`. Pour le remplacer, faut creer un fichier `.env` :

```bash
ANIMATOR_TOKEN=un-mot-de-passe-secret
```

## Tests

```bash
npm test
```
