"""Detect molecular symmetry and project Cartesian coordinates onto it."""
import json
from functools import partial

import numpy as np
from molsym import Molecule, find_point_group
from molsym.pgdetect import flowchart_helper
from molsym.symtext.general_irrep_mats import pg_to_symels
from molsym.symtext.symtext_helper import rotate_mol_to_symels

ZERO_THRESHOLD = 1e-5  # Å

# Distorted spherical tops yield several estimates of the same axis.
# The final Cartesian projection still has to pass the displacement check.
flowchart_helper.issame_axis = partial(flowchart_helper.issame_axis, tol=0.006)


def symmetrize_geometry(payload):
    data = json.loads(payload)
    numbers = np.array(data["numbers"])
    coordinates = np.array(data["coordinates"], dtype=float)
    tolerance = data["tolerance"]
    if len(numbers) == 1:
        return geometry_result("Kh", coordinates, coordinates, tolerance)

    # Equal weights within each element preserve chemical identity in the detector
    # and keep its inertia thresholds independent of the choice of mass units.
    weights = numbers / numbers.mean()
    origin = np.average(coordinates, axis=0, weights=weights)
    candidates = []
    # Pairwise distances can change by twice the maximum movement of one atom.
    for detection_tolerance in (tolerance, 2 * tolerance):
        molecule = Molecule(numbers, coordinates - origin, weights)
        molecule.tol = detection_tolerance
        try:
            point_group, axes = find_point_group(molecule)
            order, result = project(molecule, point_group, axes, tolerance)
        except (TypeError, UnboundLocalError, ValueError):
            continue
        max_shift = float(np.linalg.norm(result + origin - coordinates, axis=1).max())
        if max_shift <= tolerance:
            candidates.append((order, max_shift, point_group, result + origin))
    if not candidates:
        raise ValueError("Could not match a point group within the selected tolerance.")
    _, _, point_group, result = min(candidates, key=lambda item: (-item[0], item[1]))
    if point_group != "C1":
        centered = result - np.where(np.abs(origin) <= ZERO_THRESHOLD, origin, 0.0)
        if np.linalg.norm(centered - coordinates, axis=1).max() <= tolerance:
            result = centered
    return geometry_result(point_group, result, coordinates, tolerance)


def geometry_result(point_group, result, original, tolerance):
    cleaned = np.where(np.abs(result) <= ZERO_THRESHOLD, 0.0, result)
    max_shift = float(np.linalg.norm(cleaned - original, axis=1).max())
    if max_shift <= tolerance:
        result = cleaned
    else:
        max_shift = float(np.linalg.norm(result - original, axis=1).max())
    zeroed = bool(np.any((result == 0) & (original != 0)))
    return json.dumps({
        "pointGroup": point_group,
        "coordinates": result.tolist(),
        "maxShift": max_shift,
        "zeroed": zeroed,
    })


def project(molecule, point_group, axes, tolerance):
    if point_group == "C1":
        return 1, molecule.coords
    # Orthonormalize the axes estimated from the distorted input.
    primary, secondary = (np.array(axis, dtype=float) for axis in axes)
    if np.linalg.norm(primary):
        primary /= np.linalg.norm(primary)
        secondary -= np.dot(primary, secondary) * primary
        if np.linalg.norm(secondary) > 1e-8:
            secondary /= np.linalg.norm(secondary)
    standard, restore, _ = rotate_mol_to_symels(molecule, primary, secondary)
    positions = standard.coords.copy()
    # Remove tiny tilts of a Cartesian-aligned frame before averaging.
    cartesian_frame = np.rint(restore)
    if np.allclose(restore, cartesian_frame, atol=1e-5, rtol=0):
        restore = cartesian_frame
        positions = molecule.coords @ restore

    if point_group in ("C0v", "D0h"):
        positions[:, :2] = 0
        matrices = [np.eye(3)]
        if point_group == "D0h":
            matrices.append(-np.eye(3))
    else:
        operations, _, _ = pg_to_symels(point_group)
        matrices = [operation.rrep for operation in operations]

    numbers = molecule.atoms
    different_elements = numbers[:, None] != numbers
    projected = np.zeros_like(positions)
    permutations = []
    for matrix in matrices:
        transformed = positions @ matrix.T
        distances = np.linalg.norm(transformed[:, None, :] - positions, axis=2)
        distances[different_elements] = np.inf
        mapping = np.argmin(distances, axis=1)
        if len(set(mapping)) != len(numbers) or distances[np.arange(len(numbers)), mapping].max() > 2 * tolerance:
            raise ValueError("The detected symmetry does not give a consistent match for every atom. Try a smaller tolerance.")
        permutations.append(mapping)
        projected[mapping] += transformed
    projected /= len(matrices)

    for matrix, mapping in zip(matrices, permutations):
        if not np.allclose(projected @ matrix.T, projected[mapping], atol=1e-8, rtol=0):
            raise ValueError("The atom matches do not satisfy the detected point group. Try a smaller tolerance.")
    order = len(matrices) if point_group not in ("C0v", "D0h") else 1_000 + len(matrices)
    return order, projected @ restore.T
