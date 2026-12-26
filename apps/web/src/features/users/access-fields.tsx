'use client';

import Checkbox from '@mui/material/Checkbox';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormGroup from '@mui/material/FormGroup';
import FormHelperText from '@mui/material/FormHelperText';
import FormLabel from '@mui/material/FormLabel';
import type { FormOptions, RoleCode } from './types';

export interface Access {
  roles: RoleCode[];
  businessUnitIds: string[];
  departmentIds: string[];
}

interface Props {
  options: FormOptions;
  value: Access;
  onChange: (value: Access) => void;
}

const toggle = <T,>(items: T[], item: T) =>
  items.includes(item) ? items.filter((other) => other !== item) : [...items, item];

export function AccessFields({ options, value, onChange }: Props) {
  const selected = options.roles.filter((role) => value.roles.includes(role.code));
  const exclusive = selected.find((role) => role.exclusive);
  const readsAll = selected.some((role) => role.buAccess === 'read-all');

  function toggleRole(code: RoleCode) {
    const role = options.roles.find((option) => option.code === code);
    // Role eksklusif menggantikan pilihan lain, dan tidak memakai penugasan BU.
    if (role?.exclusive && !value.roles.includes(code)) {
      onChange({ roles: [code], businessUnitIds: [], departmentIds: [] });
    } else {
      onChange({ ...value, roles: toggle(value.roles, code) });
    }
  }

  const inUnits = (units: string[]) =>
    options.departments.filter(
      ({ businessUnitId }) => !businessUnitId || units.includes(businessUnitId),
    );

  /** Departemen di BU yang dilepas ikut dilepas. */
  function toggleUnit(id: string) {
    const businessUnitIds = toggle(value.businessUnitIds, id);
    const allowed = inUnits(businessUnitIds).map((department) => department.id);
    onChange({
      ...value,
      businessUnitIds,
      departmentIds: value.departmentIds.filter((department) => allowed.includes(department)),
    });
  }

  return (
    <>
      <FormControl component="fieldset">
        <FormLabel component="legend">Role</FormLabel>
        <FormGroup sx={{ display: 'grid', gridTemplateColumns: { sm: '1fr 1fr' } }}>
          {options.roles.map((role) => (
            <FormControlLabel
              key={role.code}
              label={role.name}
              disabled={exclusive !== undefined && exclusive.code !== role.code}
              control={
                <Checkbox
                  size="small"
                  checked={value.roles.includes(role.code)}
                  onChange={() => toggleRole(role.code)}
                />
              }
            />
          ))}
        </FormGroup>
        <FormHelperText sx={{ mx: 0 }}>
          Admin Sistem dan Auditor tidak bisa digabung dengan role lain.
        </FormHelperText>
      </FormControl>

      {!exclusive && (
        <FormControl component="fieldset">
          <FormLabel component="legend">Business Unit</FormLabel>
          <FormGroup row>
            {options.businessUnits.map((unit) => (
              <FormControlLabel
                key={unit.id}
                label={unit.name}
                control={
                  <Checkbox
                    size="small"
                    checked={value.businessUnitIds.includes(unit.id)}
                    onChange={() => toggleUnit(unit.id)}
                  />
                }
              />
            ))}
          </FormGroup>
          {readsAll && (
            <FormHelperText sx={{ mx: 0 }}>
              Direktur membaca semua BU. Pilih BU tempat ia boleh memberi approval.
            </FormHelperText>
          )}
        </FormControl>
      )}

      {!exclusive && value.businessUnitIds.length > 0 && (
        <FormControl component="fieldset">
          <FormLabel component="legend">Departemen</FormLabel>
          <FormGroup sx={{ display: 'grid', gridTemplateColumns: { sm: '1fr 1fr' } }}>
            {inUnits(value.businessUnitIds).map((department) => (
              <FormControlLabel
                key={department.id}
                label={department.name}
                control={
                  <Checkbox
                    size="small"
                    checked={value.departmentIds.includes(department.id)}
                    onChange={() =>
                      onChange({
                        ...value,
                        departmentIds: toggle(value.departmentIds, department.id),
                      })
                    }
                  />
                }
              />
            ))}
          </FormGroup>
          <FormHelperText sx={{ mx: 0 }}>
            Tempat user mengajukan permintaan. Untuk supervisor: departemen yang ia setujui, satu
            supervisor per departemen.
          </FormHelperText>
        </FormControl>
      )}
    </>
  );
}
