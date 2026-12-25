#!/usr/bin/env python3
"""Static AST index for the shipped Python files; never imports/executes them."""
import ast
import json
import symtable
import sys
from pathlib import Path


def scan(path):
    code = Path(path).read_text(encoding='utf8')
    tree = ast.parse(code, filename=path)
    scopes = symtable.symtable(code, path, 'exec')
    parents = {child: node for node in ast.walk(tree) for child in ast.iter_child_nodes(node)}
    supported = (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)
    qualified = {}
    fn_nodes = sorted((node for node in ast.walk(tree) if isinstance(node, supported)),
                      key=lambda node: (node.lineno, node.col_offset))
    for fn in fn_nodes:
        owner = parents.get(fn)
        while owner and owner not in qualified:
            owner = parents.get(owner)
        name = getattr(fn, 'name', '(lambda)')
        qualified[fn] = {
            'name': name, 'place': f'{fn.lineno}:{fn.col_offset + 1}',
            'end': f'{fn.end_lineno}:{fn.end_col_offset + 1}',
            'kind': type(fn).__name__, 'by': qualified[owner]['name'] if owner else 'file top level', 'uses': [],
        }
        p = parents.get(fn)
        if isinstance(p, ast.Call):
            qualified[fn]['uses'].append({'where': f'{p.lineno}:{p.col_offset + 1}', 'type': 'inline argument or invocation'})
    # The shipped Python helper only has module-level named functions. Fail on new scoping
    # shapes rather than silently assigning shadowed locals or dynamic references to them.
    module_defs = {fn.name: fn for fn in fn_nodes if isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)) and parents[fn] is tree}
    if len(module_defs) != sum(isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)) for fn in fn_nodes):
        raise ValueError(f'Nested or repeated named functions need Python scope indexing: {path}')
    for scope in scopes.get_children():
        for name in module_defs:
            if name in scope.get_identifiers() and not scope.lookup(name).is_global():
                raise ValueError(f'Shadowed Python reference needs scope indexing: {path}:{name}')
    for n in ast.walk(tree):
        if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load) and n.id in module_defs:
            p = parents[n]
            qualified[module_defs[n.id]]['uses'].append({'where': f'{n.lineno}:{n.col_offset + 1}', 'type': 'call' if isinstance(p, ast.Call) and p.func is n else 'reference'})
    return list(qualified.values())


print(json.dumps(scan(sys.argv[1])))
