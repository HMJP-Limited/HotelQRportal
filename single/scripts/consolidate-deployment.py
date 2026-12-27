"""Build a runtime baseline from an offline API image or collapse image-only Compose overrides.

Never copies a running container, a database, environment files or a volume.
Neither operation starts services, removes previous images or assigns releases.
"""
import argparse
import json
from pathlib import Path
import subprocess as sp
import tarfile


def capture(*args):
    return sp.check_output(args, text=True).strip()


def inspect(image):
    return json.loads(capture('docker', 'image', 'inspect', image))[0]


def runtime(source, target):
    image = inspect(source)
    config = image['Config']
    changes = ['--change', 'WORKDIR /app', '--change', 'USER node',
               '--change', 'EXPOSE 3001']
    # Fail on unknown settings. In particular, do not bake runtime secrets into images.
    if (image['Os'] != 'linux' or config.get('User') != 'node' or
            config.get('WorkingDir') != '/app' or config.get('Cmd') != ['node', 'apps/api/dist/main.js'] or
            config.get('Entrypoint') != ['docker-entrypoint.sh'] or
            config.get('ExposedPorts') != {'3001/tcp': {}} or
            config.keys() - {'User','WorkingDir','Cmd','Entrypoint','Env','ExposedPorts','Labels'}):
        raise ValueError('Unsupported API image configuration')
    for name in ['Entrypoint', 'Cmd']:
        changes.extend(['--change', name.upper() + ' ' + json.dumps(config[name])])
    for pair in config['Env']:
        if pair.split('=', 1)[0] not in ('PATH','NODE_VERSION','YARN_VERSION','NODE_ENV'):
            raise ValueError('Unexpected API environment')
        changes.extend(['--change','ENV ' + pair])
    changes.extend(['--change', 'LABEL org.opencontainers.image.base.digest=' + image['Id']])
    cid = capture('docker', 'create', '--network', 'none', image['Id'])
    try:
        # Discard superseded application outputs. The release build must supply both.
        omit = ('app/apps/api/dist',
                'app/apps/api/node_modules/.pnpm/@hotelqr+contracts@file+packages+contracts/node_modules/@hotelqr/contracts/dist',
                'etc/hostname', 'etc/hosts', 'etc/resolv.conf', '.dockerenv')
        with sp.Popen(['docker','export',cid],stdout=sp.PIPE) as read, sp.Popen(
            ['docker','import',*changes,'-'],stdin=sp.PIPE,stdout=sp.PIPE) as write:
            with tarfile.open(fileobj=read.stdout, mode='r|') as old, tarfile.open(
                    fileobj=write.stdin, mode='w|') as new:
                for member in old:
                    name = member.name.removeprefix('./')
                    if not any(name == prefix or name.startswith(prefix + '/') for prefix in omit):
                        new.addfile(member, old.extractfile(member) if member.isfile() else None)
            write.stdin.close()
            iid = write.stdout.read().decode().strip()
            if read.wait() or write.wait():
                raise RuntimeError('Image conversion failed')
        fresh = inspect(iid)
        for key in config.keys() - {'Labels'}:
            if fresh['Config'].get(key) != config[key]:
                raise ValueError('Different runtime setting ' + key)
        if fresh['Architecture'] != image['Architecture']:
            raise ValueError('Architecture changed')
        sp.run(['docker','image','tag', iid,target],check=True)
        print('API runtime layers',len(image['RootFS']['Layers']), '->',len(fresh['RootFS']['Layers']))
    finally:
        sp.run(['docker','rm',cid],check=True, stdout=sp.DEVNULL)


def consolidate(container, output, overrides):
    labels = json.loads(capture('docker','inspect','--format','{{json .Config.Labels}}',container))
    base=['docker','compose','--project-name',labels['com.docker.compose.project'],
          '--project-directory',labels['com.docker.compose.project.working_dir']]
    configs=labels['com.docker.compose.project.config_files'].split(',')
    old = base.copy()
    kept = base.copy()
    for file in configs:
        old += ['-f',file]
        try:
            data=json.loads(Path(file).read_text())
            if (set(data)=={'services'} and
                    all(set(s)=={'image'} for s in data['services'].values())):
                continue
        except (json.JSONDecodeError,TypeError,AttributeError):
            pass
        kept += ['-f',file]
    def resolve(cmd):
        return json.loads(capture(*cmd,'config','--format','json'))
    current=resolve(old)
    selected = dict(v.split('=',1) for v in overrides)
    if set(selected) - {'api','edge','guest'}:
        raise ValueError('Only api, edge and guest can be released here')
    for service,tag in selected.items():
        inspect(tag)
        current['services'][service]['image']=tag
    images={name:{'image':s['image']} for name,s in current['services'].items() if 'image' in s}
    output=Path(output).resolve()
    result=kept+['-f',str(output)]
    if str(output) in configs:
        raise ValueError('Cannot replace active configuration')
    with output.open('x') as f:
        json.dump({'services':images}, f)
    if resolve(result) != current:
        raise ValueError('Consolidated configuration mismatch')
    print(json.dumps(result))


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    actions=parser.add_subparsers(dest='action',required=True)
    api=actions.add_parser('api-runtime')
    api.add_argument('source')
    api.add_argument('target')
    compose=actions.add_parser('compose')
    compose.add_argument('container')
    compose.add_argument('output')
    compose.add_argument('override',nargs='*')
    args=parser.parse_args()
    if args.action=='api-runtime':
        runtime(args.source,args.target)
    else:
        consolidate(args.container,args.output,args.override)
