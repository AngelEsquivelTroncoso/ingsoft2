<?php

declare(strict_types=1);

/**
 * GET /admin/usuarios   (solo admin)
 */

function admin_usuarios(Contexto $c): void
{
    exigirSesion($c->usuario, $c->envioToken);
    exigirRol($c->usuario, ['admin']);

    // Nunca se selecciona password_hash.
    $filas = $c->pdo->query(
        'SELECT id, nombre, correo, rol, creado_en FROM usuarios ORDER BY id'
    )->fetchAll();

    json([
        'ok'       => true,
        'usuarios' => array_map(
            static fn (array $fila): array => [
                'id'        => (int) $fila['id'],
                'nombre'    => $fila['nombre'],
                'correo'    => $fila['correo'],
                'rol'       => $fila['rol'],
                'creado_en' => $fila['creado_en'],
            ],
            $filas
        ),
    ]);
}
