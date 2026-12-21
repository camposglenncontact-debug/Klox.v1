# Reporte de Incidencias

Tablero del equipo para reportar y seguir bugs: notas flotantes, tableros, calendario, canvas, hojas, métricas y burbujas. Es la misma página que vivía en claude.ai, pero con su propio inicio de sesión, y aquí cada persona tiene su propio escritorio, que puede compartir con un link.

Web: https://camposglenncontact-debug.github.io/Klox.v1/

## Cómo funciona

| Qué | Dónde vive |
|---|---|
| Inicio de sesión | Google, con Firebase Authentication (proyecto `klox-3e982`) |
| Notas, eventos, hojas, canvas, hilos… | Firestore, dentro de `desks/<id del escritorio>/` |
| Imágenes y videos | Supabase Storage, bucket privado `archivos` |
| Sincronizar con Google Sheets | La API de Google Sheets, con la cuenta de Google de cada persona |

- `web/shim.js` le da a la página las mismas funciones que tenía en claude.ai (`db`, `user`, `assets`, `mcp`), pero hechas con Firebase, Supabase y Google. También decide en qué escritorio estás (el `?d=` del link) y qué puedes hacer ahí.
- `sw.js` sirve las imágenes (`_blob/<id>`) desde el bucket privado, con la sesión de quien está viendo.
- `web/config.js` solo dice a qué proyectos conectarse. No tiene nada secreto: quién ve qué lo deciden las reglas de Firestore y las políticas de Supabase.

## Escritorios y quién puede entrar

Cada persona del equipo tiene su escritorio. Se crea solo la primera vez que entra, y queda en `homes/<su id>`. El link de un escritorio es la web con `?d=<id>` al final.

El dueño de un escritorio decide desde el botón **Compartir**:

- **Quien tenga el link**: *Nadie entra*, *Pueden ver* (así empieza) o *Pueden editar*. Para ver no hace falta cuenta (entra como visitante anónimo); para cambiar cualquier cosa hay que entrar con Google.
- **Personas**: un correo de Google con *Puede ver* o *Puede editar*. Entran aunque el link diga *Nadie entra*, y el escritorio les aparece en su menú.

Las ventanas y su acomodo, las burbujas y los post-its son del escritorio: los ve igual todo el que entra. Los recordatorios y mensajes privados de cada persona viven aparte (`desks/<id>/priv_<id de la persona>`) y nadie más los ve. En el celular cada quien acomoda las ventanas a su manera.

El tablero de antes de los escritorios (las colecciones sueltas en Firestore) se copia al escritorio de quien tiene `owner: true` la primera vez que entra, y el resto del equipo queda con permiso de editarlo. El original se queda donde estaba, solo para leer.

Para sumar a alguien al equipo (con escritorio propio):

1. **Firestore** → colección `members` → un documento cuyo ID es su correo de Google, con:
   - `id` (string): su id en las notas. Para alguien nuevo, `u_` y 22 letras o números al azar.
   - `owner` (boolean): `true` solo para quien administra.
2. **Supabase** → SQL Editor: `insert into public.equipo (correo) values ('correo@gmail.com');` (solo hace falta para que pueda borrar archivos).

Para alguien de fuera no hace falta nada de eso: basta con agregarlo en Compartir.

Configuración en los servicios:

- **Firebase → Authentication → Sign-in method**: Google y **Anónimo** prendidos.
- **Firestore → Reglas**: pegar `firestore.rules`.
- **Supabase → SQL Editor**: correr `supabase.sql` (necesita la tabla `equipo`, que tiene los correos y por eso no está en este repositorio).

## Notas ocultas (el ojito)

El dueño de un escritorio puede ocultar una nota con el ojito (junto al candado, en el menú ⋯ de la nota o en Compartir → "Qué notas ven los demás"). La nota y todo lo de adentro (pestañas, tarjetas, comentarios, eventos, hojas, canvas, Venn, guías de estilo y sus hilos) se mueve a colecciones `h_<nombre>` dentro del escritorio, y las reglas solo dejan que el dueño las lea o escriba: a quien edita o mira con el link no le llega nada. Una nota oculta sale de su grupo y no puede entrar a uno. `meta/hidmax` guarda el número de BUG y TAREA más alto oculto para que nadie repita uno.

## Pasar las notas de claude.ai

Abre la web con `#importar` al final (`…/Klox.v1/#importar`), elige el archivo `.klox` y dale a "Pasar todo". Las notas entran a tu escritorio, y las personas del archivo quedan con permiso de editarlo. Solo se puede pasar a tu propio escritorio.

## Actualizar la web

La página se sigue haciendo en claude.ai. Para pasar una versión nueva:

```sh
python3 tools/standalone.py incidencias.html .   # incidencias.html = el HTML de la página en claude.ai
```

`tools/standalone.py` le hace a la página los cambios para esta web; lo de los escritorios (menú, Compartir) está en `tools/desks.js` y `tools/desks.css`.

`web/fb.js` es Firebase empaquetado en un archivo (para no depender de otro sitio). Para rehacerlo: `cd tools && npm install && npm run build:fb`.

## Pruebas locales

Usan los emuladores de Firebase y un Supabase de mentira, así que no tocan los datos reales.

```sh
cd tools && npm install && npm run emulators   # en otra terminal
node tests/serve.js                            # en otra terminal
node tests/e2e.js      # escritorios, compartir, visitantes, permisos, imágenes
node tests/legacy.js   # el tablero de antes pasa al escritorio del dueño
node tests/tareas.js   # tablero de tareas, marcos del canvas, guía de estilo
node tests/ojito.js    # notas ocultas: a los demás no les llega nada
node tests/subtareas.js # tarea principal con subtareas: se completa sola
node tests/flujo.js    # diagrama de flujo: figuras, flechas, ejemplos y qué significa cada figura
node tests/equipo.js    # Equipo: todo el equipo con nombre y foto, agregar y quitar, mensajes a quien no abre tu escritorio
node tests/sus-tareas.js # permiso "Ver y sus tareas" y tareas de otros escritorios en Mis pendientes
KLOX_FILE=archivo.klox KLOX_OWNER=<id dueño del archivo> node tests/imp.js
```
