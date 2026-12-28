# Desplegar Vitral en el clúster

De pruebas: **sin copias de seguridad, así que no guardes aquí nada que no tengas en otro sitio.**

Todo lo del clúster está en los manifiestos de `xuty-lab/xuty-dev`, y Flux los aplica. Esta guía sirve para una instalación desde cero.

## Qué cambia

| Dónde | Qué |
|---|---|
| `apps/vitral` | La web con su API, y el servicio de transferencias en la red del nodo |
| `access` | El cliente de Hydra, y el que descarga la imagen |
| `infrastructure/block-io` | Pide una clave (`ACCESS_TOKEN`), y deja entrar a la API de Vitral. **Se reinicia** |
| `identity/bia` | Acepta peticiones desde Vitral, para dar permisos. **Se reinicia** |
| `identity/keto` | Deja entrar a Vitral |
| `database` | Deja entrar a Vitral, y un Job crea su base de datos |
| `infrastructure/image-automation` | Flux sigue las versiones nuevas |

No abre ningún puerto en el router ni necesita tocar Cloudflare: `*.xuty.dev` ya llega.

## 1. Publicar la imagen

Al subir `main` a Forgejo, el flujo pasa las pruebas, crea la versión 1.0.0 y publica `registry.xuty.dev/vitral:1.0.0`. Espera a que termine antes de seguir.

## 2. Crear los secretos

En la raíz de `xuty-dev`. Los valores son al azar y no se enseñan:

```bash
umask 077
SECRET="$(openssl rand -hex 32)"
./sops-secret.sh -n hydra-client-pull-vitral -N identity -l CLIENT_ID=pull-vitral -l CLIENT_SECRET="$SECRET"
printf '{"auths":{"registry.xuty.dev":{"auth":"%s"}}}' "$(printf 'pull-vitral:%s' "$SECRET" | base64 -w0)" > /tmp/config.json
./sops-secret.sh -n registry-pull -N vitral -t docker-registry -f config.json=/tmp/config.json
shred -u /tmp/config.json

SECRET="$(openssl rand -hex 32)"; TOKEN="$(openssl rand -hex 32)"; DATABASE="$(openssl rand -hex 32)"
./sops-secret.sh -n hydra-client-vitral -N identity -l CLIENT_ID=vitral -l CLIENT_SECRET="$SECRET"
./sops-secret.sh -n block-io-access -N block-io -l ACCESS_TOKEN="$TOKEN"
./sops-secret.sh -n postgres-vitral -N database -l VITRAL_PASSWORD="$DATABASE"
./sops-secret.sh -n vitral -N vitral -l OAUTH_CLIENT_SECRET="$SECRET" -l BLOCK_IO_TOKEN="$TOKEN" \
  -l DATABASE_PASSWORD="$DATABASE" -l TRANSFER_SECRET="$(openssl rand -hex 32)"
unset SECRET TOKEN DATABASE
```

## 3. Subir los secretos

```bash
git pull --rebase --autostash && git add secrets && git status --short
```

Revísalo, haz el commit y súbelo. Los secretos y los manifiestos van **en el mismo commit**: si falta uno, Flux no aplica esa capa.

## 4. La base de datos

La crea el Job `postgres-vitral` (`database/vitral.yaml`) en cuanto Flux lo aplica. Hasta entonces Vitral se reinicia, y es normal. Las tablas las crea Vitral al arrancar.

```bash
kubectl -n database logs job/postgres-vitral
```

Se puede repetir sin perder nada. Para cambiar la contraseña, cámbiala en los dos secretos (`secrets/database/postgres-vitral.yaml` y `secrets/vitral/vitral.yaml`), súbelos y borra el Job: Flux lo vuelve a crear.

## 5. Darte permiso

Solo para el primer administrador. A los demás se les da desde Vitral, en *Administrar → Personas*.

La orden crea también los [perfiles](diseno.md#permisos) la primera vez.

En una terminal, y déjala abierta:

```bash
kubectl -n identity port-forward svc/kratos-admin 4434:80 & kubectl -n identity port-forward svc/keto-read 4466:80 & kubectl -n identity port-forward svc/keto-write 4467:80 & wait
```

En otra, en la raíz de Vitral, con tu usuario de Bia:

```bash
npm run grant-access -- xuty
```

## 6. Comprobar

```bash
kubectl -n vitral get pods
```

Los dos tienen que estar listos. El de transferencias solo lo está cuando ha conectado con la API.

1. Entra en `https://vitral.litline.dev`, sube un fichero grande y descárgalo.
2. Repítelo desde el móvil con datos, que es donde la conexión directa puede fallar.

## Actualizar a los perfiles

Una sola vez, para pasar de los roles `vitral-user` y `vitral-admin` a los [perfiles](diseno.md#permisos). **El orden importa**: la versión nueva pregunta por permisos que antes no existían, y sin ellos nadie puede subir ni compartir.

**1. Bia primero.** Sube sus cambios y espera a que se despliegue y publique `@litline/bia` 1.13.0:

```bash
npm view @litline/bia version
```

**2. Los perfiles en Keto.** Con los puertos del [paso 5](#5-darte-permiso) abiertos y tu usuario de Bia:

```bash
npm run grant-access -- xuty
```

Cada persona pasa del rol viejo al perfil equivalente, en una sola operación. La versión de Vitral que ya está desplegada sigue funcionando con ellos. Se puede repetir sin miedo.

**3. El cliente nuevo**, en la raíz de Vitral y antes del commit. Sin esto el flujo no compila:

```bash
npm install @litline/bia@^1.13.0
```

**4. Sube Vitral.** Quien tuviera quitado compartir se queda con un máximo de 0 enlaces, que se cambia en su ficha.

## Dar de alta otra aplicación

Para que otra [guarde aquí sus ficheros](diseno.md#aplicaciones). En el clúster se declara en `xuty-lab/xuty-dev`:

1. **Su cliente**, en `access/clients`: `client_credentials`, `accessTokenStrategy: jwt` y `audience: [vitral]`. Con su secreto, como los demás.
2. **Su perfil**, en `access/vitral/applications.json`. Una tarea lo escribe en Keto cada 10 minutos, y se lo quita a la cuenta de servicio que no esté ahí.

El perfil tiene que existir: los primeros los crea [`grant-access`](#5-darte-permiso).

En local, con el Ory de Bia, lo hace todo un comando. Enseña el secreto una sola vez:

```bash
npm run add-application -- surco-vitral
```

## El servicio de la aplicación

La aplicación usa su propio servicio, `vitral-quic`. Va en la misma imagen y en el mismo pod que el de los navegadores.

1. Sube Vitral a `main` y espera a que Flux ponga la versión nueva. La primera imagen tarda bastante más, porque compila Rust.
2. **Después**, en la raíz de `xuty-dev`, aplica el parche. Antes no: la imagen anterior no tiene el programa.

```bash
git pull --rebase && git apply --3way ../../webs/vitral/deploy/quic.patch && git diff --stat HEAD
```

3. Haz el commit y súbelo. El pod tiene que quedar en `2/2`:

```bash
kubectl -n vitral logs deploy/vitral-transfer -c quic
```

Tiene que decir `Connected with the API`. No hay que crear secretos ni abrir puertos.

**Los instaladores** los hace [el pipeline](#publicar-los-instaladores). También se pueden hacer en tu equipo, con Docker, y quedan en `dist/app`:

```bash
npm run build:app
```

**El de Android** se firma con una clave. Créala una vez:

```bash
sh scripts/android-key.sh
```

- Queda en `~/.config/vitral`, fuera del repositorio. **Guarda una copia de sus dos ficheros en otro sitio**: un móvil solo acepta una versión nueva si lleva la misma clave. Si se pierde, hay que desinstalar la aplicación y volver a instalarla.
- Para hacer solo ese instalador: `npm run build:app -- android`.
- Para instalarlo con el móvil conectado por USB y la depuración activada: `adb install -r dist/app/Vitral_<versión>_arm64.apk`.
- También vale copiar el fichero al móvil y abrirlo. Android pedirá permiso para instalar aplicaciones de ese origen.
- **Google va a exigir que los autores se identifiquen.** Desde septiembre de 2026 en Brasil, Indonesia, Singapur y Tailandia, y [en el resto durante 2027][verificacion]. Lo no registrado se podrá seguir instalando por USB o con [un proceso más largo][verificacion-2].

[verificacion]: https://android-developers.googleblog.com/2026/03/android-developer-verification.html
[verificacion-2]: https://android-developers.googleblog.com/2026/06/android-developer-verification.html

## Publicar los instaladores

Vitral los ofrece en la portada, en los ajustes y en el menú de la cuenta, y se descargan de GitHub. **Por el túnel de Cloudflare no pasa ninguno.** Vitral tarda hasta 10 minutos en ver uno nuevo.

**No hay que hacer nada.** Al subir a `main`, el trabajo `app` del pipeline compila los tres sistemas, uno detrás de otro, y los publica en las [releases de GitHub](https://github.com/litline/vitral/releases). Solo lo hace si `native/` ha cambiado desde los que hay allí: la aplicación carga la web, así que lo demás no le afecta. Si falla, se repite desde Forgejo, o solo con la siguiente versión.

**La primera vez tarda bastante**, porque prepara las herramientas.

Lo que necesita está en `xuty-dev`:

- El token de GitHub es el mismo del espejo, `github-mirror-litline`. La tarea `forgejo-bootstrap` se lo da al pipeline como `GH_TOKEN`. Si caduca, se cambia solo allí.
- `INSTALLERS_REPOSITORY`, en `apps/vitral/deployment.yaml`, dice a Vitral de qué repositorio los ofrece. Sin ella no ofrece ninguno.
- La clave que firma Android va en el secreto `actions-vitral`. Se pone una vez, en la raíz de `xuty-dev`. Después, commit y push:

```bash
SOPS_AGE_KEY_FILE="$PWD/age.key" ./sops-secret.sh -n actions-vitral -N forgejo --edit \
  -l ANDROID_KEYSTORE="$(base64 -w0 ~/.config/vitral/android.jks)" \
  -l ANDROID_KEYSTORE_PASSWORD="$(cat ~/.config/vitral/android.pass)"
```

Forgejo la recibe en unos 10 minutos. Mientras no la tenga, el pipeline publica Windows y Linux, y avisa de que falta Android.

- **`xuty-dev` es público**, así que la clave queda a la vista de todos, cifrada. Los demás secretos se pueden cambiar si algún día se escapa `age.key`; esta no, porque los móviles solo aceptan la misma. Cuida `age.key` como si fuera ella.
- **Los hechos hasta la 1.4.0 no sirven:** van a `vitral.xuty.dev`, que ya no existe. Hay que instalar los nuevos.

## Si algo va mal

| Se ve | Mira |
|---|---|
| `ImagePullBackOff` | Que la imagen exista. El permiso de descarga puede tardar 10 minutos en llegar a Keto |
| `vitral` se reinicia | `kubectl -n vitral logs deploy/vitral`. Suele ser la base de datos del paso 4 |
| "Todavía no puedes entrar" | El paso 5. Los permisos se recuerdan 30 segundos |
| Nadie puede subir ni compartir tras actualizar | [Los perfiles](#actualizar-a-los-perfiles): falta el paso 2 |
| "Bia no responde" en Administración | Que Bia sea la 1.13.0 o posterior, y que `ALLOWED_ORIGINS` incluya a Vitral |
| Las transferencias no empiezan | `kubectl -n vitral logs deploy/vitral-transfer`. Tiene que decir `Connected with the API` |
| La aplicación abre el navegador para entrar, pero no entra | Que Vitral sea de una versión con ese login. La aplicación y la web tienen que ser las dos posteriores a la 1.3.0 |
| La de Android abre el navegador, entras, y no vuelve | Que Vitral sea de una versión que conozca la de Android: la posterior a la 1.3.1 |
| La aplicación tiene el borde del sistema, y no el suyo | Que la web y la aplicación sean las dos de una versión con la ventana propia. Una aplicación nueva con una web antigua lo recupera a los cinco segundos |
| La aplicación no transfiere, y la web sí | El contenedor `quic` del mismo pod, con la orden de arriba |
| El trabajo `app` recibe un 401 o un 403 de GitHub | El token de `github-mirror-litline`: que no haya caducado, y que tenga *Contents: read and write* en `litline/vitral` |
| El trabajo `app` dice que falta la etiqueta | El espejo de `vitral` en Forgejo: *Settings → Mirror settings* |
| "Esta red no permite conectar" | Es la red del dispositivo. Prueba con otra |

**Para quitarlo:** revierte el commit. Flux borra lo de Vitral, pero la base de datos y lo guardado en Block IO se quedan.

## Límites

20 GB por persona y 80 GB entre todos. Las variables `DEFAULT_QUOTA` y `STORAGE_LIMIT` solo cuentan en el primer arranque: después se cambian en *Administrar → Espacio*, y por perfil o persona en sus apartados.
