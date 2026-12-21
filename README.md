# Hay Cupo

App web para estudios chicos de reformer: horarios fijos, camas, faltas, recuperaciones y cuotas. La usan la dueña y las profes; las alumnas crean su cuenta con una invitación de la dueña.

Demo con datos inventados: https://hay-cupo-demo.vercel.app

## Qué hace
- **Hoy y Semana:** quién viene a cada clase y qué camas están libres.
- **Faltas y recuperaciones:** con aviso a tiempo, vencimiento y máximo por mes. Las reglas las pone cada estudio.
- **Cuotas:** según las veces por semana, con pagos y correcciones que quedan registradas.
- **Página pública** de cada estudio, con WhatsApp, logo y un color.
- **Permisos:** la profe ve sus clases, pero no pagos, precios ni teléfonos. Un estudio nunca ve a otro.

## Probarla en tu computadora
Hace falta Node 24. No hace falta Docker ni ninguna cuenta: PostgreSQL viene incluido.

```
npm install
npm run dev
```

Abrí http://localhost:3000. La primera vez se crea `.env.local` con claves al azar; `CLAVE_INVENTADA` es la contraseña de las cuentas inventadas `duena@aljibe.test` y `belen@aljibe.test`.

| Comando | Para qué |
|---|---|
| `npm run celular` | Abrirla desde el teléfono, con el mismo wifi |
| `npm run demo` | Verla como la demo publicada, en http://localhost:3200 |
| `npm test` | Compilar y correr todas las pruebas (usa Microsoft Edge) |
| `npm run publicar-base` | Preparar la base de Neon ([PUBLICAR.md](PUBLICAR.md)) |
| `npm run admin` | Alta de estudios, contraseñas y copias ([PUBLICAR.md](PUBLICAR.md)) |

## Cómo está hecha
Next.js, React, TypeScript, PostgreSQL y Better Auth. Sin librería de estilos ni ORM.

- **Los permisos están en la base**, no solo en las pantallas. Cada consulta dice quién mira y PostgreSQL filtra las filas (RLS).
- **La app no escribe directo en las tablas:** llama a funciones que revisan el rol y las reglas. Por eso dos personas no pueden ocupar la última cama a la vez.
- **El ingreso usa otro usuario de la base:** la app no puede leer contraseñas.

| Carpeta | Qué tiene |
|---|---|
| `app`, `componentes` | Pantallas |
| `lib` | Consultas, acciones e ingreso |
| `base` | Tablas, permisos y funciones, en orden. Lo ya aplicado no se edita: se agrega un archivo |
| `demo` | Lo que solo existe en la demo |
| `scripts` | Arranque local, publicación y administración |
| `pruebas` | Pruebas de permisos, reglas y recorridos en el navegador |

El nombre de la app se cambia en `lib/marca.ts`. Las decisiones de producto están en [PRODUCT.md](PRODUCT.md).
