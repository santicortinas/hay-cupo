# Hay Cupo

*Borrador. Proyecto propio, con un estudio y alumnas inventados.*

**Una app para que un estudio chico de reformer sepa qué camas tiene libres y quién puede recuperar una clase.**

Demo: https://hay-cupo-demo.vercel.app

![Pantalla Hoy en computadora](hoy-computadora.png)

## El problema
En un estudio de reformer hay pocas camas y cada alumna tiene la suya en un horario fijo. Cuando una falta con aviso, esa cama se libera y ella tiene derecho a recuperar la clase. Llevarlo a mano obliga a cruzar horarios, faltas, vencimientos y lugares libres.

## Qué decidí
- **Empezar por el día de hoy.** La primera pantalla responde qué clases hay, quién viene y qué lugar quedó libre.
- **El verde de las clases significa una sola cosa: libre.** Así se ve de un vistazo dónde hay lugar.
- **Ocupar un lugar en dos toques.** Se toca un lugar libre y se elige a la alumna. La app solo ofrece a quienes pueden recuperar en esa clase.
- **Las alumnas entran solo con invitación.** La dueña les manda un enlace de un solo uso y ellas crean su cuenta. Ven sus clases, avisan que faltan, reservan y reciben un aviso en el celular si se libera un lugar.
- **Dejar cosas afuera.** Sin cobros en línea, chat ni fichas médicas.

![Pantalla Hoy en celular](hoy-celular.png)

## Lo difícil
**Dos personas y una sola cama.** Si dos personas asignan el último lugar al mismo tiempo, entra una sola. La regla vive en la base de datos, y hay una prueba que lo intenta.

**Cada quien ve lo suyo.** La profe no ve pagos, precios ni teléfonos, y un estudio no ve a otro. Lo decide la base, no la pantalla: aunque alguien se saltee la app, no recibe los datos.

**Una demo abierta sin que se rompa.** Cualquiera entra con un botón y puede tocar todo lo cotidiano. La primera visita de cada día la encuentra como nueva.

![Página pública del estudio](pagina-publica.png)

## Resultado
Una app funcionando en celular y computadora, con 185 pruebas automáticas de reglas, permisos, recorridos y accesibilidad.

Todavía no la usa un estudio real. El próximo paso es probarla con uno.

**Hecha con:** Next.js, React, TypeScript, PostgreSQL, Neon y Vercel. Desarrollada con ayuda de Claude Code.
