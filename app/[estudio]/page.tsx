import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import imagen from "@/app/ingresar/estudio.jpg";
import { Lugares } from "@/componentes/Lugares";
import { PedirPrueba } from "@/componentes/PedirPrueba";
import { bordeDe, DIAS, enDias, fecha, letraSobre, pesos } from "@/lib/formato";
import { MARCA } from "@/lib/marca";
import { leerPagina } from "@/lib/pagina";

export async function generateMetadata({ params }: PageProps<"/[estudio]">): Promise<Metadata> {
  const { estudio } = await params;
  const p = await leerPagina(estudio);
  if (!p) return { title: "No encontrada" };
  const description = p.descripcion ?? `Horarios y contacto de ${p.nombre}.`;
  return {
    title: { absolute: p.nombre },
    description,
    metadataBase: new URL(process.env.BETTER_AUTH_URL!),
    openGraph: { title: p.nombre, description, locale: "es_AR", type: "website", images: p.fotos[0] && `/${estudio}/foto/${p.fotos[0]}` },
    robots: p.publicada ? undefined : { index: false },
  };
}

export default async function PaginaPublica({ params }: PageProps<"/[estudio]">) {
  const { estudio } = await params;
  const p = await leerPagina(estudio);
  if (!p) notFound();
  const escribir = p.whatsapp &&
    `https://wa.me/${p.whatsapp.slice(1)}?text=${encodeURIComponent(`Hola! Vi la página de ${p.nombre} y quiero consultar por las clases.`)}`;
  const planes = p.planes ?? [];
  return (
    <div className="publica" style={{ "--color": p.color, "--letra": letraSobre(p.color), "--borde-color": bordeDe(p.color) } as React.CSSProperties}>
      {!p.publicada && (
        <p className="sin-publicar">
          Todavía no está publicada: solo la ves vos. <Link href="/panel/pagina">Editar</Link>
        </p>
      )}
      <main>
        <header className="portada">
          <div className="portada-texto">
            {/* El nombre ya está en el título de al lado. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {p.logo && <img className="logo" src={`/${estudio}/logo?v=${p.logo}`} alt="" />}
            <h1>{p.nombre}</h1>
            {p.descripcion && <p>{p.descripcion}</p>}
            {escribir && (
              <a className="boton" href={escribir} target="_blank" rel="noopener noreferrer">
                Escribir por WhatsApp
              </a>
            )}
          </div>
          <div className="portada-foto">
            {p.fotos[0] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/${estudio}/foto/${p.fotos[0]}`} alt="" fetchPriority="high" />
            ) : (
              <>
                <Image src={imagen} alt="" fill preload placeholder="blur" sizes="(min-width: 960px) 50vw, 100vw" />
                <small>Imagen ilustrativa</small>
              </>
            )}
          </div>
        </header>
        <div className="publica-datos">
          <div>
          {!!p.lugares?.length && (
            <section aria-labelledby="t-lugares">
              <h2 id="t-lugares">{p.lugares.some((l) => l.hay) ? "Esta semana hay lugar" : "Esta semana está completa"}</h2>
              <p>{p.lugares.some((l) => l.hay) ? <>Los horarios <span className="con-lugar">en verde</span> tienen lugar en los próximos 7 días. Tocá uno para {p.prueba ? "pedir tu clase de prueba" : "consultar"}.</> : "Escribinos y te avisamos cuando se libere un lugar."}</p>
              <Lugares nombre={p.nombre} whatsapp={p.whatsapp} lugares={p.lugares} prueba={p.prueba} />
            </section>
          )}
          {!p.lugares?.length && p.prueba && p.whatsapp && (
            <section className="prueba" aria-labelledby="t-prueba">
              <h2 id="t-prueba">Vení a probar una clase</h2>
              {p.prueba.detalle && <p>{p.prueba.detalle}</p>}
              <PedirPrueba nombre={p.nombre} whatsapp={p.whatsapp} horarios={p.horarios} />
            </section>
          )}
          {!p.lugares?.length && p.horarios.length > 0 && (
            <section aria-labelledby="t-horarios">
              <h2 id="t-horarios">Horarios</h2>
              <dl>
                {p.horarios.map((h) => (
                  <div key={h.dia}>
                    <dt>{DIAS[h.dia - 1]}</dt>
                    <dd className="horas">
                      {h.horas.map((hora) => (
                        <span key={hora}>{hora}</span>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          </div>
          <div>
          {planes.length > 0 && (
            <section aria-labelledby="t-precios">
              <h2 id="t-precios">{planes.some((x) => x.sueltas) ? "Precios" : "Precios por mes"}</h2>
              <dl>
                {planes.map((x) => (
                  <div key={x.nombre}>
                    <dt>
                      {x.nombre}
                      {x.sueltas && x.dias && <small>Se paga una vez. Vence a los {enDias(x.dias)}</small>}
                      {!x.sueltas && planes.some((y) => y.sueltas) && <small>Por mes</small>}
                      {x.descripcion && <small>{x.descripcion}</small>}
                    </dt>
                    <dd>{pesos(x.precio)}{x.nuevo && <small>Desde {fecha(x.nuevo.desde, { month: "long" })}: {pesos(x.nuevo.precio)}</small>}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {p.direccion && (
            <section aria-labelledby="t-donde">
              <h2 id="t-donde">Dónde queda</h2>
              <p>{p.direccion}</p>
              <a
                className="boton suave"
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.direccion)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Ver en el mapa
              </a>
            </section>
          )}
          {p.preguntas.length > 0 && (
            <section className="preguntas" aria-labelledby="t-preguntas">
              <h2 id="t-preguntas">Preguntas frecuentes</h2>
              {p.preguntas.map((q) => (
                <details key={q.pregunta}>
                  <summary>{q.pregunta}</summary>
                  <p>{q.respuesta}</p>
                </details>
              ))}
            </section>
          )}
          </div>
          {p.fotos.length > 1 && (
            <section className="ancha" aria-labelledby="t-fotos">
              <h2 id="t-fotos">El estudio</h2>
              <ul className="galeria">
                {p.fotos.slice(1).map((id, i) => (
                  <li key={id}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/${estudio}/foto/${id}`} alt={`Foto ${i + 1} de ${p.nombre}`} loading="lazy" />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </main>
      <footer>Página hecha con {MARCA}</footer>
    </div>
  );
}
