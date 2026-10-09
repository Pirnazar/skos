import { notFound } from "next/navigation";

/** Любой неизвестный адрес внутри /ru или /tk → локализованная страница 404 в общем layout. */
export default function CatchAll() {
  notFound();
}
