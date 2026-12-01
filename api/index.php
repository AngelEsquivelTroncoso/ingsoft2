<?php

declare(strict_types=1);

/**
 * CAREXP — front controller de la API.
 *
 * Todas las rutas entran acá (ver .htaccess) y se despachan a un manejador
 * de api/rutas/*.php. El contrato de entrada y salida es el mismo que
 * documenta el README del proyecto: este archivo no inventa campos.
 *
 * Requiere PHP 8.1+ y la base carexp_db_3fn (db/carexp_db_3fn.sql).
 */

$config = require __DIR__ . '/config.php';

date_default_timezone_set($config['zona_horaria']);

// Errores al log, nunca dentro del JSON.
ini_set('display_errors', '0');
ini_set('log_errors', '1');

require __DIR__ . '/lib/http.php';
require __DIR__ . '/lib/db.php';
require __DIR__ . '/lib/contexto.php';
require __DIR__ . '/lib/auth.php';
require __DIR__ . '/lib/dominio.php';

require __DIR__ . '/rutas/auth.php';
require __DIR__ . '/rutas/vehiculos.php';
require __DIR__ . '/rutas/taller.php';
require __DIR__ . '/rutas/solicitudes.php';
require __DIR__ . '/rutas/ventas.php';
require __DIR__ . '/rutas/admin.php';

aplicarCors($config['origenes']);

/**
 * Tabla de rutas. El orden importa: la primera que coincide gana, por eso las
 * rutas literales (/vehiculos/buscar) van antes que las paramétricas.
 *
 * @var array<int, array{0: string, 1: string, 2: string}>
 */
$rutas = [
    ['POST',  '/auth/login',                        'auth_login'],
    ['POST',  '/auth/registro',                     'auth_registro'],
    ['GET',   '/auth/sesion',                       'auth_sesion'],
    ['POST',  '/auth/cerrar-sesion',                'auth_cerrar'],

    ['POST',  '/vehiculos',                         'vehiculos_crear'],
    ['GET',   '/vehiculos/buscar',                  'vehiculos_buscar'],
    ['GET',   '/vehiculos/catalogo',                'vehiculos_catalogo'],
    ['GET',   '/vehiculos/disponibles',             'vehiculos_disponibles'],
    ['GET',   '/vehiculos/{codigo}',                'vehiculos_ficha'],
    ['GET',   '/imagenes',                          'imagenes_listar'],
    ['GET',   '/taller/vehiculos/{codigo}/historial', 'taller_historial'],

    ['POST',  '/ventas/contacto',                   'solicitudes_contacto'],
    ['POST',  '/financiamiento/solicitudes',        'solicitudes_financiamiento'],
    ['POST',  '/seguros/cotizaciones',              'solicitudes_seguro'],
    ['GET',   '/solicitudes',                       'solicitudes_listar'],
    ['PATCH', '/solicitudes/{id}/asignar',          'solicitudes_asignar'],

    ['GET',   '/almacen',                           'almacen_listar'],

    ['GET',   '/ventas/resumen',                    'ventas_resumen'],
    ['POST',  '/ventas/nueva',                      'ventas_nueva'],

    ['GET',   '/admin/usuarios',                    'admin_usuarios'],
];

/** Patrón con {param} -> expresión regular con grupos con nombre. */
function regexDeRuta(string $patron): string
{
    $partes = array_values(array_filter(explode('/', $patron), 'strlen'));

    $partes = array_map(
        static function (string $parte): string {
            if (preg_match('/^\{(\w+)\}$/', $parte, $coincidencia) === 1) {
                return '(?P<' . $coincidencia[1] . '>[^/]+)';
            }

            return preg_quote($parte, '#');
        },
        $partes
    );

    return '#^/' . implode('/', $partes) . '$#';
}

try {
    $pdo = pdo($config['db'], $config['desfase_mysql']);

    $token = tokenDePeticion();
    $usuario = usuarioPorToken($pdo, $token);

    $contexto = new Contexto(
        pdo: $pdo,
        config: $config,
        usuario: $usuario,
        envioToken: $token !== null,
        cuerpo: cuerpoJson(),
        query: $_GET,
    );

    $metodo = metodoPeticion();
    $ruta = rutaDePeticion();

    foreach ($rutas as [$verbo, $patron, $manejador]) {
        if ($verbo !== $metodo) {
            continue;
        }

        if (preg_match(regexDeRuta($patron), $ruta, $coincidencias) !== 1) {
            continue;
        }

        foreach ($coincidencias as $clave => $valor) {
            if (is_string($clave)) {
                $contexto->params[$clave] = urldecode((string) $valor);
            }
        }

        $manejador($contexto);

        // Todo manejador termina en json(), que corta la ejecución.
        error(500, 'SIN_RESPUESTA', 'El manejador no generó una respuesta.');
    }

    error(404, 'NO_ENCONTRADO', 'Endpoint no encontrado.');
} catch (PDOException $excepcion) {
    error_log('[carexp] PDO: ' . $excepcion->getMessage());

    if ($excepcion->getCode() === '23000') {
        error(409, 'CONFLICTO', 'La operación entra en conflicto con datos existentes.');
    }

    error(
        500,
        'ERROR_SERVIDOR',
        $config['depurar']
            ? 'Error de base de datos: ' . $excepcion->getMessage()
            : 'No se pudo completar la operación.'
    );
} catch (Throwable $excepcion) {
    error_log('[carexp] ' . $excepcion->getMessage());

    error(
        500,
        'ERROR_SERVIDOR',
        $config['depurar'] ? $excepcion->getMessage() : 'No se pudo completar la operación.'
    );
}
