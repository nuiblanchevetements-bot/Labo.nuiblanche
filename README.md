# Labo.nuiblanche

App de mostrador de nuiblanche reorganizada en módulos, en un solo `index.html` (ES5, pensada para iPad).

- **1.1 Stock**: nuevo artículo, stock disponible y artículos.
- **1.2 Ventas**: Mostrador (venta), Encargos, informes, Histórico, resumen de hoy, movimientos de hoy y cierre de caja.
- **Histórico** (dentro de Ventas): todo lo vendido, agrupado por artículo, con foto, tipo, talla, color, estampado, precio, margen y fechas de venta. Se puede buscar (pana, verde, leopardo…), filtrar por tipo y ordenar por más recientes o más vendidos. Al borrar un artículo que ya se vendió, su foto y su ficha se guardan en el Histórico.
- **Encargos** (dentro de Ventas): cliente, teléfono, correo electrónico, origen (WhatsApp, web, Instagram, tienda…), fecha de entrega, notas y estado (pendiente, en preparación, listo). Las piezas pueden venir del stock (quedan reservadas: se restan de la tienda al guardar y vuelven si se quitan o se cancela el encargo) o ser a medida (con tipo, descripción, precio y hasta 4 fotos; se pueden modificar). Al cobrar se crea la venta y entra en caja e informes. «Avisar por WhatsApp» y «Avisar por correo» abren WhatsApp o el correo con el mensaje escrito; el mensaje habitual se puede cambiar ({cliente}, {piezas} y {total} se rellenan solos).
- **1.3 Laboratorio**: materias primas (Pana, Borrego, Cintas… con su unidad; m2 con largo × ancho), productos con su coste y calculadora de escenarios. Fabricar un producto crea las piezas en Stock y descuenta las materias primas.
- **Ajustes**: copia de seguridad (descarga versión 3; carga copias versión 2 y 3), PIN e instalación en el iPad.

## Estilo

Estilo «Calma»: fondo beige, turquesa solo en lo que se toca (lleno para la acción principal, claro para la secundaria), tarjetas sin bordes con sombra suave, botones en píldora, títulos en Cormorant Garamond y texto en Inter. Los colores están en las variables de `:root` y el resto en el bloque «Estilo Calma» al final del `<style>`.

## Móvil

En pantallas de hasta 640 px: barra fija abajo (Inicio · Stock · + Nuevo artículo · Ventas · Laboratorio) en las pantallas principales, nunca en mitad de un alta o una venta; resumen de hoy en Inicio; cabecera fija para volver atrás; botón de seguir siempre visible al dar de alta o editar un artículo; pestañas del Laboratorio en una fila. El iPad no cambia.

## Datos

Abierta como página normal (por ejemplo con GitHub Pages), la app guarda los datos solo en el navegador del dispositivo, en un almacén propio llamado `labo-nuiblanche`. No lee ni modifica los datos del Mostrador del iPad (`mostrador-tienda`), aunque las dos se sirvan desde la misma dirección.

Para pasar los artículos de la app antigua: en la app antigua, Ajustes → Descargar copia de seguridad; en esta, Ajustes → Cargar copia de seguridad.

## Instalarla en el móvil

Con GitHub Pages activado, abre `https://nuiblanchevetements-bot.github.io/Labo.nuiblanche/` en Chrome, toca el menú ⋮ y elige **Instalar aplicación** (o **Añadir a pantalla de inicio**). Se instala como **nuiblanche** con el icono del ojo y la montaña, se abre a pantalla completa y funciona sin conexión (`manifest.json`, iconos `icon-*.png` y `sw.js`).
