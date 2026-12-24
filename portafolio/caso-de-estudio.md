# Hay Cupo

*Proyecto propio, con un estudio y alumnas inventados.*

**Una app para que un estudio chico de reformer sepa qué camas tiene libres y quién puede ocuparlas.**

Demo: https://hay-cupo-demo.vercel.app

![Pantalla Hoy en computadora: la próxima clase con sus seis camas y lo que hay para resolver](hoy-computadora.png)

## El problema
En un estudio de reformer hay pocas camas y cada alumna tiene la suya en un horario fijo. Cuando una falta con aviso, esa cama se libera y ella tiene derecho a recuperar la clase. Llevarlo a mano obliga a cruzar horarios, faltas, vencimientos, pagos y lugares libres.

## Qué hace

| Quién | Para qué la usa |
|---|---|
| **Dueña** | Ve qué lugares quedaron libres, a quién ofrecérselos y quién debe la cuota |
| **Profe** | Ve sus clases y carga faltas |
| **Alumna** | Reserva, avisa que no va y sigue su progreso desde el celular |
| **Quien busca estudio** | Mira precios y horarios con lugar, y pide una clase de prueba por WhatsApp |

## Qué decidí
**Empezar por la próxima clase.** La pantalla Hoy muestra el salón visto de arriba, con un reformer por cama. Tocar a una alumna carga su falta y tocar un lugar libre lo ocupa.

**Que se note que es para reformer.** El dibujo de la cama se repite en toda la app. En Hoy, la luz que entra por la ventana cambia con la hora de la clase y los carros se mueven unos segundos si la clase está en curso. En la app de la alumna, el carro avanza a medida que se acerca su día. Si alguien prefiere menos movimiento, queda todo quieto.

**Que la app proponga, y la dueña decida.** Si a una alumna se le vence una clase, la app busca dónde puede venir y deja escrito el mensaje de WhatsApp. No manda nada sola.

![En el celular, el salón de la próxima clase y las propuestas para ocupar lugares libres](hoy-celular.png)

**El verde de las clases significa una sola cosa: libre.** Cada estudio pone su color y su logo, pero ese verde es igual para todos.

**Que la alumna entienda su mes de un vistazo.** Un cuadrado por clase, con el día: a cuáles fue, cuáles le quedan y cuál perdió o puede recuperar.

![La app de la alumna: su próxima clase, su mes y su progreso](alumna.png)

**Sacar peso de las pantallas.** La primera versión metía todo en tarjetas iguales y nada se destacaba. Ahora cada pantalla muestra una cosa en grande: la hora de la próxima clase, la plata que falta cobrar. Lo demás va en listas simples, y las explicaciones largas se abren al tocarlas.

**Cobrar sin abrir ventanas.** En el celular, el cobro se abre en la misma lista. En computadora, la lista va a la izquierda y el cobro a la derecha. Al cargar un pago, pasa a la alumna que sigue.

![Cuotas en computadora, con la lista y el cobro al costado](cuotas-computadora.png)

**Que cada estudio elija qué mostrar.** La página pública puede marcar en qué horarios hay lugar, pero viene apagado: también lo vería la competencia. Nunca dice cuántos lugares quedan ni quién va.

![Página pública con la foto del estudio, los precios y los horarios que tienen lugar](pagina-publica.png)

**Dejar cosas afuera.** Sin cobros en línea, chat ni fichas médicas.

## Lo difícil
**Dos personas y una sola cama.** Si dos personas asignan el último lugar al mismo tiempo, entra una sola. La regla vive en la base de datos, y hay una prueba que lo intenta.

**Turnos fijos y sueltos en la misma cama.** Una alumna viene todas las semanas, otra dos veces por mes y otra solo a recuperar. La fija no pierde su cama por una reserva suelta, y a quien ya tomó un lugar libre no se le quita.

**Cada quien ve lo suyo.** La profe no ve pagos, precios ni teléfonos, y un estudio no ve a otro. Lo decide la base, no la pantalla: aunque alguien se saltee la app, no recibe los datos.

**Pantallas que quedaron viejas.** Si algo cambió en otro dispositivo, la app avisa en vez de pisarlo. Y un pago repetido por mala conexión no se carga dos veces.

**Una demo abierta sin que se rompa.** Cualquiera entra con un botón y puede tocar todo lo cotidiano. La primera visita de cada día la encuentra como nueva.

## Resultado
Una app funcionando en celular y computadora, que se puede agregar al inicio del teléfono y manda avisos. Tiene 265 pruebas automáticas de reglas, permisos, recorridos y accesibilidad.

Todavía no la usa un estudio real. El próximo paso es probarla con uno.

**Hecha con:** Next.js, React, TypeScript, PostgreSQL, Neon y Vercel. Desarrollada con ayuda de Claude Code.
