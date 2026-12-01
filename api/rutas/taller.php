<?php

declare(strict_types=1);

/**
 * GET /taller/vehiculos/{codigo}/historial   (público)
 */

function taller_historial(Contexto $c): void
{
    $vehiculo = vehiculoPorCodigo($c->pdo, $c->params['codigo']);

    if ($vehiculo === null) {
        error(404, 'VEHICULO_NO_ENCONTRADO', 'El vehículo no existe en el catálogo.');
    }

    $consulta = $c->pdo->prepare(
        'SELECT fecha, tipo, descripcion
           FROM historial_taller
          WHERE vehiculo_id = (SELECT id FROM vehiculos WHERE codigo = :codigo)
          ORDER BY fecha ASC, id ASC'
    );
    $consulta->execute(['codigo' => $c->params['codigo']]);

    json([
        'ok'            => true,
        'vehiculoId'    => $c->params['codigo'],
        'intervenciones' => array_map(
            static fn (array $fila): array => [
                'fecha'   => $fila['fecha'],
                'tipo'    => $fila['tipo'],
                'detalle' => $fila['descripcion'],
            ],
            $consulta->fetchAll()
        ),
    ]);
}
