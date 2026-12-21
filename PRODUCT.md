# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack
Next.js 16, TypeScript, PostgreSQL con permisos por fila, Better Auth, Playwright. En esta computadora corre con `embedded-postgres`, sin Docker; publicada, en Neon. Sin Express, Prisma ni Firebase. No atarse a funciones exclusivas de Vercel.

## Users
- **Dueña** de un estudio chico de reformer, una sola sede, Argentina. Maneja todo, muchas veces desde el celular y entre clase y clase. No tiene por qué saber de tecnología.
- **Profe:** ve sus clases y sus alumnas; registra asistencia y faltas. No ve pagos, teléfonos ni ajustes, ni quién está recuperando, y no asigna recuperaciones.
- **Visitante:** ve la página pública del estudio sin iniciar sesión.
- Las alumnas son registros: no tienen cuenta ni pantallas.

## Product Purpose
Saber qué camas están ocupadas y libres, cargar faltas y ubicar las recuperaciones sin confusiones. También cuotas y una página pública. Es un proyecto de portafolio que podría venderse con cuota mensual.

## Positioning
Al cargar una falta, muestra enseguida los lugares libres para recuperar y deja escrito el mensaje de WhatsApp para la alumna.

## Operating Context
Hipótesis sin validar: muchos estudios chicos manejan las faltas por WhatsApp. Las reglas (aviso mínimo, vencimiento, máximo mensual) se configuran por estudio.

## Capabilities and Constraints
- Primera versión: horarios y camas, faltas y recuperaciones, cuotas con pagos parciales, pausas, página pública y demo.
- Correcciones de faltas y pagos con registro de quién y cuándo; no se borra lo anterior.
- Cuota según las veces por semana (1, 2, 3 o más); se crea con un botón, vence el 10. Cada estudio decide si la pausa se paga completa o se descuentan esos días.
- Página pública en `/nombre-del-estudio`: nombre, logo (200 KB), un color, descripción, dirección, horarios, precios opcionales y WhatsApp. Nace sin publicar. No muestra alumnas, profes ni camas.
- Demo (`DEMO=1`): dos botones, una sola copia compartida que se reinicia en la primera entrada del día. No se cambian contraseñas, profes, página ni logo. Pasos para publicarla: `PUBLICAR.md`.
- Afuera: acceso de alumnas, pedido de clase de prueba, packs y clases sueltas, cobros dentro de la app, chat, fichas médicas.
- Hora de Argentina. Datos mínimos, nada médico.

## Brand Commitments
- Nombre provisorio: "Hay Cupo", definido en un solo lugar del código. La marca no usa la palabra "pilates".
- Español rioplatense, simple y claro.
- Profesional y minimalista: blanco, tinta casi negra y verde solo para "libre". Se descartaron las baldosas y el borravino. Tiene que sentirse un producto real, no una plantilla.
- Celular primero, y muy bien en computadora.

## Evidence on Hand
No hay clientes, testimonios ni números. No inventarlos. Los datos de la demo son ficticios.

## Product Principles
1. La cama libre se ve antes que cualquier otra cosa.
2. Cada tarea frecuente se resuelve en pocos toques.
3. Se entiende sin ayuda y sin jerga.
4. El color nunca es la única señal.

## Accessibility & Inclusion
Teclado, contraste AA, textos claros y botones cómodos (mínimo 44 px).
