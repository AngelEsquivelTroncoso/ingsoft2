<?php

declare(strict_types=1);

/**
 * CAREXP — configuración del backend.
 *
 * Las credenciales se pueden sobreescribir con variables de entorno para no
 * dejarlas fijas en el repositorio:
 *   CAREXP_DB_HOST, CAREXP_DB_PORT, CAREXP_DB_NAME,
 *   CAREXP_DB_USER, CAREXP_DB_PASS
 */

return [
    'db' => [
        // "localhost" hace que PDO use el socket de XAMPP
        // (/opt/lampp/var/mysql/mysql.sock, definido en php.ini).
        'host'    => getenv('CAREXP_DB_HOST') ?: 'localhost',
        'puerto'  => (int) (getenv('CAREXP_DB_PORT') ?: 3306),
        'nombre'  => getenv('CAREXP_DB_NAME') ?: 'carexp_db_3fn',
        'usuario' => getenv('CAREXP_DB_USER') ?: 'carexp_app',
        'clave'   => getenv('CAREXP_DB_PASS') ?: 'carexp_2026_local',
        'charset' => 'utf8mb4',
    ],

    // Vida del token de sesión, en horas.
    'sesion_horas' => 8,

    // Zona horaria única para PHP y MySQL: si difieren, los "Hace 12 min"
    // del panel salen corridos.
    'zona_horaria' => 'America/Mexico_City',
    'desfase_mysql' => '-06:00',

    // Orígenes extra permitidos por CORS. Solo hacen falta si el sitio se
    // sirve desde otro puerto (por ejemplo python3 -m http.server 8000).
    'origenes' => [
        'http://localhost:8000',
        'http://127.0.0.1:8000',
    ],

    // Carpeta de fotos del catálogo. No es de subida libre: el vendedor
    // elige un archivo de esta lista, así que la carpeta es de solo lectura
    // para el servidor. La ruta que se guarda en la base es relativa al
    // sitio ('img/vehiculos/versa.jpg').
    'imagenes_dir' => dirname(__DIR__) . '/img/vehiculos',
    'imagenes_url' => 'img/vehiculos',

    // true = los errores 500 incluyen el mensaje de MySQL. Solo en local.
    'depurar' => true,
];
