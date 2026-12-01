<?php

declare(strict_types=1);

/**
 * Conexión PDO única (una por petición).
 */

function pdo(array $cfg, string $desfaseMysql): PDO
{
    static $pdo = null;

    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $dsn = sprintf(
        'mysql:host=%s;port=%d;dbname=%s;charset=%s',
        $cfg['host'],
        $cfg['puerto'],
        $cfg['nombre'],
        $cfg['charset']
    );

    $pdo = new PDO($dsn, $cfg['usuario'], $cfg['clave'], [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ]);

    // NOW() y CURDATE() deben hablar la misma zona horaria que PHP.
    $pdo->exec("SET time_zone = " . $pdo->quote($desfaseMysql));

    return $pdo;
}
