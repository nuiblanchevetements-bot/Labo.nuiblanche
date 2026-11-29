# Labo.nuiblanche

App de mostrador de nuiblanche reorganizada en módulos, en un solo `index.html` (ES5, pensada para iPad).

- **1.1 Stock**: nuevo artículo, stock disponible y artículos.
- **1.2 Ventas**: Mostrador (venta), informes, resumen de hoy, movimientos de hoy y cierre de caja.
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
