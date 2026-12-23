import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildSchema, getNamedType, isObjectType } from 'graphql';
import { MANUAL_RULES } from '../rbac/rules.js';

const PROCEDURE_TYPES = new Set([
  'ProcedureDocument',
  'ProcedureRoleAccess',
  'SupervisedPractice',
]);

/** Relation fields outside the procedures module that return procedure data. */
function procedureRelationCoordinates(): string[] {
  const schema = buildSchema(
    readFileSync(join(import.meta.dirname, '../../schema.gql'), 'utf8'),
  );
  const coordinates: string[] = [];
  for (const type of Object.values(schema.getTypeMap())) {
    if (!isObjectType(type) || type.name.startsWith('__')) continue;
    if (type.name === 'Query' || type.name === 'Mutation') continue;
    for (const field of Object.values(type.getFields())) {
      const target = getNamedType(field.type).name;
      const fromProcedure =
        type.name === 'ProcedureDocument' &&
        isObjectType(getNamedType(field.type));
      if (PROCEDURE_TYPES.has(target) || (fromProcedure && target !== 'User')) {
        coordinates.push(`${type.name}.${field.name}`);
      }
    }
  }
  return coordinates.sort();
}

describe('RBAC rules for generated procedure relation fields (TH-01 RF-04)', () => {
  it('every relation field reaching procedure data has a manual rule', () => {
    const coordinates = procedureRelationCoordinates();
    expect(coordinates.length).toBeGreaterThan(0);
    expect(coordinates.filter((coord) => !MANUAL_RULES[coord])).toEqual([]);
  });

  it('documents and role grants need procedures.document.manage; practices need procedures.practice.read', () => {
    for (const coord of [
      'User.procedureDocuments',
      'Role.procedureRoleAccesses',
      'KnowledgeChunk.procedureDocument',
      'ProcedureRoleAccess.procedureDocument',
      'ProcedureDocument.replacesDocument',
      'ProcedureDocument.procedureDocumentsAsReplacesDocument',
      'ProcedureDocument.knowledgeChunks',
    ]) {
      expect(MANUAL_RULES[coord], coord).toEqual([
        'procedures.document.manage',
      ]);
    }
    for (const coord of [
      'User.supervisedPracticesAsTraineeUser',
      'User.supervisedPracticesAsSupervisorUser',
      'ProcedureDocument.supervisedPractices',
    ]) {
      expect(MANUAL_RULES[coord], coord).toEqual(['procedures.practice.read']);
    }
  });
});
