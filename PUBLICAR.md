# Publicar la demo

Vercel gratis es solo para uso personal, sin fines comerciales: sirve para el portafolio, no para vender.

## 1. Neon (la base)
1. Creá la cuenta en neon.com, con el plan Free.
2. Creá un proyecto: nombre `hay-cupo-demo`, Postgres 18, región AWS São Paulo. No actives Neon Auth.
3. Apretá **Connect**, apagá **Connection pooling** y copiá la conexión. Es la clave de administradora: no la pegues en un chat ni en Vercel.

## 2. Vercel (la app)
1. Creá la cuenta en vercel.com, con el plan Hobby.
2. En la terminal, dentro de esta carpeta: `npx vercel login` y después `npx vercel link`. Elegí crear un proyecto nuevo.
3. En el panel, en **Settings > Domains**, mirá la dirección que te dio.

## 3. Conectar las dos
1. Creá un archivo `.env.neon` en esta carpeta, con dos líneas:
   ```
   BASE_ADMIN_URL=la conexión de Neon
   BETTER_AUTH_URL=https://la-direccion.vercel.app
   ```
2. `npm run publicar-base` prepara la base y crea `.env.vercel`.
3. En Vercel, **Settings > Environment Variables**: pegá el contenido de `.env.vercel`, solo para **Production** y marcadas como sensibles. `CRON_SECRET` es la clave con la que Vercel pide los recordatorios del día antes, todos los días entre las 10 y las 11 (`vercel.json`). En otro hosting, cualquier reloj sirve: tiene que pedir `/api/recordatorios` con el encabezado `Authorization: Bearer` y esa clave.
4. `npx vercel --prod` sube la app.
5. En Vercel, **Firewall**: una regla de límite de pedidos por IP. El plan gratis permite una sola.

Los dos archivos `.env` quedan solo en esta computadora: no se suben.

## Después de cada cambio
Si cambió algo en `base`, primero `npm run publicar-base`. Después, `npx vercel --prod`.

# Publicar la app para estudios reales

Va aparte de la demo: otro proyecto de Neon, otro proyecto de Vercel y otras claves. **El plan gratis de Vercel no sirve para esto.** Antes de cargar personas reales, consultá las condiciones de uso y de privacidad con un profesional.

1. Creá un proyecto nuevo en Neon, también en São Paulo, y otro en Vercel.
2. Completá `.env.neon-real` igual que `.env.neon`, con los datos de los proyectos nuevos.
3. `npm run publicar-base -- real` prepara la base vacía y crea `.env.vercel-real`. No carga datos inventados ni la variable `DEMO`.
4. Pegá `.env.vercel-real` en el proyecto **nuevo** de Vercel. Ojo: esta carpeta está enlazada a la demo. Antes de subir la app real, corré `npx vercel link` y elegí el proyecto nuevo.

## Recuperar la contraseña por mail
La pantalla ya está. Para que mande mails hace falta un servicio con el formato de Resend y un dominio propio verificado. En Vercel, en el proyecto real, cargá `MAIL_CLAVE` (la clave del servicio, sensible) y `MAIL_DESDE` (por ejemplo `Hay Cupo <no-responder@tudominio.com>`), y volvé a publicar. Sin esas dos, la pantalla explica a quién pedirle el acceso. En la demo nunca se mandan.

## Administrar
`<base>` es `local`, `real` o `demo`.

```
npm run admin -- alta <base> "Nombre del estudio" "Nombre de la dueña" mail
npm run admin -- clave <base> mail
npm run admin -- copiar <base>
npm run admin -- recuperar <base> copias/archivo.json
```

- **alta** y **clave** muestran una contraseña provisoria. Pasala por un medio privado.
- **copiar** guarda todo en `copias`, con datos personales y contraseñas cifradas en un solo sentido. No la compartas ni la subas.
- **recuperar** solo funciona en una base recién preparada y sin estudios: nunca pisa datos. Después hay que ingresar de nuevo.

Las copias no son automáticas. Con estudios reales, hacé una por día como mínimo y guardala también fuera de esta computadora.
